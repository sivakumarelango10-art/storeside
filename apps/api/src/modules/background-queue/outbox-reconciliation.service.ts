import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ValidatedEnv } from '../../config/env.validation';
import { PrismaService } from '../../database/prisma.service';
import {
  DEMO_REFUND_OUTBOX_EVENT,
  DemoRefundOutboxPayload,
  RefundProcessorService,
} from '../payments/refund-processor.service';
import { BackgroundQueueService } from './background-queue.service';

export interface OutboxReconciliationSummary {
  scannedCount: number;
  redispatchedCount: number;
  processedDueCount: number;
  recoveredStaleCount: number;
  skippedNotDueCount: number;
  skippedInFlightCount: number;
  failedCount: number;
}

/**
 * Periodically scans pending `outbox_events` (triggered via Cloud Scheduler on the private worker)
 * to recover tasks missed by post-commit queue submission failures or stale expired tasks.
 */
@Injectable()
export class OutboxReconciliationService {
  private readonly logger = new Logger(OutboxReconciliationService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<ValidatedEnv, true>,
    private readonly backgroundQueueService: BackgroundQueueService,
    private readonly refundProcessor: RefundProcessorService,
  ) {}

  async reconcilePendingOutbox(nowOverride?: Date): Promise<OutboxReconciliationSummary> {
    if (!this.prisma.isConfigured() || this.running) {
      return {
        scannedCount: 0,
        redispatchedCount: 0,
        processedDueCount: 0,
        recoveredStaleCount: 0,
        skippedNotDueCount: 0,
        skippedInFlightCount: 0,
        failedCount: 0,
      };
    }

    this.running = true;
    const now = nowOverride ?? new Date();
    const batchSize = this.configService.get('OUTBOX_RECONCILE_BATCH_SIZE', { infer: true });
    const staleGraceMs = this.configService.get('OUTBOX_STALE_DISPATCH_GRACE_MS', { infer: true });

    const summary: OutboxReconciliationSummary = {
      scannedCount: 0,
      redispatchedCount: 0,
      processedDueCount: 0,
      recoveredStaleCount: 0,
      skippedNotDueCount: 0,
      skippedInFlightCount: 0,
      failedCount: 0,
    };

    try {
      const pendingEvents = await this.prisma.outboxEvent.findMany({
        where: {
          aggregateType: 'refund',
          eventType: DEMO_REFUND_OUTBOX_EVENT,
          processedAt: null,
          deadLetteredAt: null,
        },
        orderBy: { createdAt: 'asc' },
        take: batchSize,
      });

      summary.scannedCount = pendingEvents.length;

      for (const evt of pendingEvents) {
        const evtWithSchedule = evt as typeof evt & {
          nextAttemptAt?: Date | null;
          claimExpiresAt?: Date | null;
        };
        if (
          evtWithSchedule.nextAttemptAt &&
          evtWithSchedule.nextAttemptAt.getTime() > now.getTime()
        ) {
          summary.skippedNotDueCount += 1;
          continue;
        }
        if (
          evtWithSchedule.claimExpiresAt &&
          evtWithSchedule.claimExpiresAt.getTime() > now.getTime()
        ) {
          summary.skippedInFlightCount += 1;
          continue;
        }
        const payload = (evt.payload ?? {}) as DemoRefundOutboxPayload;
        const dispatch = payload.dispatch;
        const processAfterMs = payload.processAfter ? Date.parse(payload.processAfter) : 0;
        const isDue = !Number.isFinite(processAfterMs) || processAfterMs <= now.getTime();
        const needsInitialDispatch =
          !dispatch ||
          dispatch.status === 'pending_dispatch' ||
          dispatch.status === 'dispatch_failed';

        if (needsInitialDispatch) {
          if (isDue) {
            const result = await this.refundProcessor.processOutboxEventById(evt.id, now);
            if (result.outcome === 'completed') {
              summary.processedDueCount += 1;
            } else if (result.outcome === 'locked') {
              summary.skippedInFlightCount += 1;
            } else if (result.outcome === 'failed') {
              summary.failedCount += 1;
            }
          } else {
            const dispatchResult = await this.backgroundQueueService.dispatchDemoRefundAfterCommit({
              outboxEventId: evt.id,
              payload,
            });
            if (dispatchResult.dispatched) {
              summary.redispatchedCount += 1;
            } else {
              summary.failedCount += 1;
            }
          }
          continue;
        }

        if (!isDue) {
          summary.skippedNotDueCount += 1;
          continue;
        }

        const dispatchedAtMs = dispatch.dispatchedAt ? Date.parse(dispatch.dispatchedAt) : 0;
        const anchorMs = Math.max(
          Number.isFinite(processAfterMs) ? processAfterMs : 0,
          Number.isFinite(dispatchedAtMs) ? dispatchedAtMs : 0,
        );
        const isStale = now.getTime() - anchorMs >= staleGraceMs;

        if (!isStale) {
          summary.skippedInFlightCount += 1;
          continue;
        }

        const staleResult = await this.refundProcessor.processOutboxEventById(evt.id, now);
        if (staleResult.outcome === 'completed') {
          summary.recoveredStaleCount += 1;
        } else if (staleResult.outcome === 'locked') {
          summary.skippedInFlightCount += 1;
        } else if (staleResult.outcome === 'failed') {
          summary.failedCount += 1;
        }
      }

      return summary;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Outbox reconciliation failed: ${message}`);
      throw error;
    } finally {
      this.running = false;
    }
  }
}
