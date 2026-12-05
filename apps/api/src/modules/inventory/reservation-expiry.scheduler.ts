import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ValidatedEnv } from '../../config/env.validation';
import { PrismaService } from '../../database/prisma.service';
import { ReservationsService } from './reservations.service';

export interface ReservationExpirySweepSummary {
  skipped: boolean;
  reason?: 'already_running' | 'shutting_down' | 'database_not_configured';
  batchesProcessed: number;
  expiredGroupCount: number;
  expiredDetachedCheckoutCount: number;
  failed: boolean;
}

/**
 * Periodically expires overdue active reservation groups in bounded batches via `ReservationsService`.
 * Multi-instance safety is enforced at the database layer using `FOR UPDATE SKIP LOCKED`.
 */
@Injectable()
export class ReservationExpiryScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReservationExpiryScheduler.name);
  private timer: NodeJS.Timeout | null = null;
  private inFlightSweep: Promise<ReservationExpirySweepSummary> | null = null;
  private shuttingDown = false;

  constructor(
    private readonly configService: ConfigService<ValidatedEnv, true>,
    private readonly prisma: PrismaService,
    private readonly reservationsService: ReservationsService,
  ) {}

  onApplicationBootstrap(): void {
    try {
      const enabled = this.configService.get('RESERVATION_EXPIRY_ENABLED', { infer: true });
      if (!enabled) {
        this.logger.log('Reservation expiry interval polling disabled by configuration');
        return;
      }

      if (!this.isDatabaseConfigured()) {
        this.logger.warn(
          'DATABASE_URL is not configured; reservation expiry scheduler will not poll',
        );
        return;
      }

      const intervalMs = this.configService.get('RESERVATION_EXPIRY_INTERVAL_MS', { infer: true });
      const batchSize = this.configService.get('RESERVATION_EXPIRY_BATCH_SIZE', { infer: true });
      const maxBatches = this.configService.get('RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN', {
        infer: true,
      });

      this.timer = setInterval(() => {
        void this.runSweep();
      }, intervalMs);
      this.timer.unref?.();

      this.logger.log(
        `Reservation expiry scheduler started (intervalMs=${intervalMs}, batchSize=${batchSize}, maxBatchesPerRun=${maxBatches})`,
      );
    } catch (error: unknown) {
      // Never fail API startup if scheduler setup encounters an unexpected configuration error.
      const message = error instanceof Error ? error.message : 'Unknown initialization error';
      this.logger.error(`Failed to initialize reservation expiry scheduler: ${message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    if (this.inFlightSweep) {
      this.logger.log('Waiting for active reservation expiry sweep to finish before shutdown');
      await this.inFlightSweep;
    }
  }

  /**
   * Executes a single non-overlapping bounded expiry sweep across overdue active reservation groups.
   */
  runSweep(): Promise<ReservationExpirySweepSummary> {
    if (this.shuttingDown) {
      return Promise.resolve({
        skipped: true,
        reason: 'shutting_down',
        batchesProcessed: 0,
        expiredGroupCount: 0,
        expiredDetachedCheckoutCount: 0,
        failed: false,
      });
    }

    if (this.inFlightSweep) {
      return Promise.resolve({
        skipped: true,
        reason: 'already_running',
        batchesProcessed: 0,
        expiredGroupCount: 0,
        expiredDetachedCheckoutCount: 0,
        failed: false,
      });
    }

    if (!this.isDatabaseConfigured()) {
      return Promise.resolve({
        skipped: true,
        reason: 'database_not_configured',
        batchesProcessed: 0,
        expiredGroupCount: 0,
        expiredDetachedCheckoutCount: 0,
        failed: false,
      });
    }

    const sweepPromise = this.executeSweep().finally(() => {
      if (this.inFlightSweep === sweepPromise) {
        this.inFlightSweep = null;
      }
    });
    this.inFlightSweep = sweepPromise;
    return sweepPromise;
  }

  private async executeSweep(): Promise<ReservationExpirySweepSummary> {
    const batchSize = this.configService.get('RESERVATION_EXPIRY_BATCH_SIZE', { infer: true });
    const maxBatches = this.configService.get('RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN', {
      infer: true,
    });

    let batchesProcessed = 0;
    let expiredGroupCount = 0;
    let expiredDetachedCheckoutCount = 0;

    try {
      for (let batch = 0; batch < maxBatches; batch += 1) {
        if (this.shuttingDown) {
          break;
        }

        const result =
          await this.reservationsService.expireExpiredReservationGroupsBatch(batchSize);
        const batchDetachedCount = result.expiredDetachedCheckoutCount ?? 0;

        batchesProcessed += 1;
        expiredGroupCount += result.expiredGroupCount;
        expiredDetachedCheckoutCount += batchDetachedCount;

        if (result.expiredGroupCount < batchSize && batchDetachedCount < batchSize) {
          break;
        }
      }

      if (expiredGroupCount > 0 || expiredDetachedCheckoutCount > 0) {
        this.logger.log(
          `Expired ${expiredGroupCount} overdue reservation group(s) and ${expiredDetachedCheckoutCount} detached checkout session(s) across ${batchesProcessed} batch(es)`,
        );
      }

      return {
        skipped: false,
        batchesProcessed,
        expiredGroupCount,
        expiredDetachedCheckoutCount,
        failed: false,
      };
    } catch (error: unknown) {
      const safeMessage = error instanceof Error ? error.message : 'Unknown expiry sweep error';
      this.logger.error(
        `Reservation expiry sweep halted after ${batchesProcessed} batch(es): ${safeMessage}`,
      );
      return {
        skipped: false,
        batchesProcessed,
        expiredGroupCount,
        expiredDetachedCheckoutCount,
        failed: true,
      };
    }
  }

  private isDatabaseConfigured(): boolean {
    const maybePrisma = this.prisma as unknown as { isConfigured?: () => boolean };
    return typeof maybePrisma.isConfigured === 'function' ? maybePrisma.isConfigured() : true;
  }
}
