import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrderStatus, PaymentStatus, Prisma, RefundStatus } from '@prisma/client';
import { ValidatedEnv } from '../../config/env.validation';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PAYMENT_GATEWAY_TOKEN, PaymentGatewayProvider } from './payment-gateway.interface';

export const DEMO_REFUND_OUTBOX_EVENT = 'demo.refund.complete';
export const DEFAULT_DEMO_REFUND_DELAY_MS = 8_000;
const WORKER_POLL_INTERVAL_MS = 3_000;

export interface RefundSweepSummary {
  completedCount: number;
  failedCount: number;
  failed: boolean;
}

export type ProcessRefundTaskOutcome =
  'completed' | 'already_processed' | 'not_due' | 'locked' | 'not_found' | 'failed';

export interface ProcessRefundTaskResult {
  outcome: ProcessRefundTaskOutcome;
  outboxEventId: string;
  refundId?: string;
  processAfter?: string;
  retryAfterSeconds?: number;
  errorMessage?: string;
}

export interface DemoRefundDispatchMetadata {
  status: 'pending_dispatch' | 'dispatched' | 'dispatch_failed';
  taskName: string | null;
  dispatchedAt: string | null;
  attempts: number;
  lastError: string | null;
}

export interface DemoRefundOutboxPayload {
  orderId?: string;
  paymentId?: string;
  refundId?: string;
  storeId?: string;
  processAfter?: string;
  dispatch?: DemoRefundDispatchMetadata;
}

/**
 * Reliably advances simulated demo refunds from `pending` to `succeeded` via `outbox_events`
 * after the demo eligibility delay, using PostgreSQL row locking and atomic refund status claims.
 */
@Injectable()
export class RefundProcessorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RefundProcessorService.name);
  private timer: NodeJS.Timeout | null = null;
  private timerTickRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Inject(PAYMENT_GATEWAY_TOKEN)
    private readonly paymentGateway: PaymentGatewayProvider,
    @Optional()
    private readonly configService?: ConfigService<ValidatedEnv, true>,
  ) {}

  onModuleInit(): void {
    const isTestEnv = process.env['NODE_ENV'] === 'test' || Boolean(process.env['VITEST']);
    const isProdEnv =
      (this.configService?.get('NODE_ENV', { infer: true }) ?? process.env['NODE_ENV']) ===
      'production';
    const pollerEnabled =
      this.configService?.get('REFUND_POLLER_ENABLED', { infer: true }) ??
      process.env['REFUND_POLLER_ENABLED'] === 'true';

    // In production (Cloud Run) and test runs, delayed refunds are driven by external worker tasks
    // and scheduled outbox reconciliation rather than uncoordinated container polling intervals.
    if (isTestEnv || isProdEnv || !pollerEnabled || !this.prisma.isConfigured()) {
      return;
    }

    this.timer = setInterval(() => {
      if (this.timerTickRunning) {
        return;
      }
      this.timerTickRunning = true;
      void this.processDueDemoRefundsWithReport()
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(`Demo refund sweep skipped cycle: ${message}`);
        })
        .finally(() => {
          this.timerTickRunning = false;
        });
    }, WORKER_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async processOutboxEventById(
    outboxEventId: string,
    nowOverride?: Date,
  ): Promise<ProcessRefundTaskResult> {
    if (!this.prisma.isConfigured()) {
      return {
        outcome: 'failed',
        outboxEventId,
        errorMessage: 'Database is not configured',
      };
    }

    const now = nowOverride ?? new Date();
    const outboxClient = this.prisma.outboxEvent as unknown as {
      findUnique?: (args: { where: { id: string } }) => Promise<{
        id: string;
        aggregateType: string;
        aggregateId: string;
        eventType: string;
        payload: Prisma.JsonValue;
        processedAt: Date | null;
      } | null>;
      findMany: (args: { where: Record<string, unknown>; take?: number }) => Promise<
        Array<{
          id: string;
          aggregateType: string;
          aggregateId: string;
          eventType: string;
          payload: Prisma.JsonValue;
          processedAt: Date | null;
        }>
      >;
    };

    const existing =
      typeof outboxClient.findUnique === 'function'
        ? await outboxClient.findUnique({ where: { id: outboxEventId } })
        : ((
            await outboxClient.findMany({
              where: { id: outboxEventId },
              take: 1,
            })
          )[0] ?? null);

    if (
      !existing ||
      existing.aggregateType !== 'refund' ||
      existing.eventType !== DEMO_REFUND_OUTBOX_EVENT
    ) {
      return {
        outcome: 'not_found',
        outboxEventId,
      };
    }

    const payload = (existing.payload ?? {}) as DemoRefundOutboxPayload;
    const refundId = payload.refundId ?? existing.aggregateId;

    if (existing.processedAt !== null) {
      return {
        outcome: 'already_processed',
        outboxEventId,
        refundId,
      };
    }

    const processAfterMs = payload.processAfter ? Date.parse(payload.processAfter) : 0;
    if (Number.isFinite(processAfterMs) && processAfterMs > now.getTime()) {
      const retryAfterSeconds = Math.max(1, Math.ceil((processAfterMs - now.getTime()) / 1000));
      return {
        outcome: 'not_due',
        outboxEventId,
        refundId,
        processAfter: payload.processAfter,
        retryAfterSeconds,
      };
    }

    try {
      const transitioned = await this.completeSingleDemoRefund(existing.id, refundId, now);
      if (transitioned) {
        return {
          outcome: 'completed',
          outboxEventId,
          refundId,
        };
      }

      const refreshed =
        typeof outboxClient.findUnique === 'function'
          ? await outboxClient.findUnique({ where: { id: outboxEventId } })
          : ((await outboxClient.findMany({ where: { id: outboxEventId }, take: 1 }))[0] ?? null);

      if (refreshed?.processedAt !== null) {
        return {
          outcome: 'already_processed',
          outboxEventId,
          refundId,
        };
      }

      return {
        outcome: 'locked',
        outboxEventId,
        refundId,
        retryAfterSeconds: 2,
        errorMessage: 'Refund outbox event is currently locked by another worker',
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown refund worker error';
      try {
        await this.prisma.outboxEvent.update({
          where: { id: existing.id },
          data: {
            attempts: { increment: 1 },
            lastError: message.slice(0, 500),
          },
        });
      } catch {
        // Best effort error capture on outbox record
      }
      return {
        outcome: 'failed',
        outboxEventId,
        refundId,
        errorMessage: message.slice(0, 200),
      };
    }
  }

  async processDueDemoRefunds(nowOverride?: Date): Promise<number> {
    const summary = await this.processDueDemoRefundsWithReport(nowOverride);
    return summary.completedCount;
  }

  async processDueDemoRefundsWithReport(nowOverride?: Date): Promise<RefundSweepSummary> {
    if (!this.prisma.isConfigured()) {
      return { completedCount: 0, failedCount: 0, failed: false };
    }

    const now = nowOverride ?? new Date();
    let completedCount = 0;
    let failedCount = 0;

    try {
      const pendingEvents = await this.prisma.outboxEvent.findMany({
        where: {
          aggregateType: 'refund',
          eventType: DEMO_REFUND_OUTBOX_EVENT,
          processedAt: null,
        },
        orderBy: { createdAt: 'asc' },
        take: 25,
      });

      for (const evt of pendingEvents) {
        const payload = (evt.payload ?? {}) as DemoRefundOutboxPayload;
        const processAfterMs = payload.processAfter ? Date.parse(payload.processAfter) : 0;
        if (Number.isFinite(processAfterMs) && processAfterMs > now.getTime()) {
          continue;
        }

        const refundId = payload.refundId ?? evt.aggregateId;
        try {
          const transitioned = await this.completeSingleDemoRefund(evt.id, refundId, now);
          if (transitioned) {
            completedCount += 1;
          }
        } catch (error: unknown) {
          failedCount += 1;
          const message = error instanceof Error ? error.message : 'Unknown refund worker error';
          this.logger.error(`Failed processing demo refund outbox event ${evt.id}: ${message}`);
          try {
            await this.prisma.outboxEvent.update({
              where: { id: evt.id },
              data: {
                attempts: { increment: 1 },
                lastError: message.slice(0, 500),
              },
            });
          } catch {
            // Preserve failure reporting even if recording lastError fails.
          }
        }
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown refund query error';
      this.logger.error(`Demo refund sweep halted during outbox query: ${message}`);
      return {
        completedCount,
        failedCount: Math.max(1, failedCount),
        failed: true,
      };
    }

    return {
      completedCount,
      failedCount,
      failed: failedCount > 0,
    };
  }

  private async lockPendingOutboxEventRow(
    tx: Prisma.TransactionClient,
    outboxEventId: string,
  ): Promise<boolean> {
    const rawClient = tx as unknown as {
      $queryRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
    };

    if (typeof rawClient.$queryRaw !== 'function') {
      return true;
    }

    const lockedRows =
      await rawClient.$queryRaw`SELECT id FROM public.outbox_events WHERE id = ${outboxEventId}::uuid AND processed_at IS NULL FOR UPDATE SKIP LOCKED`;
    return Array.isArray(lockedRows) && lockedRows.length > 0;
  }

  private async completeSingleDemoRefund(
    outboxEventId: string,
    refundId: string,
    completedAt: Date,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await this.lockPendingOutboxEventRow(tx, outboxEventId);
      if (!locked) {
        return false;
      }

      const refund = await tx.refund.findUnique({
        where: { id: refundId },
        include: {
          order: {
            select: {
              id: true,
              storeId: true,
              status: true,
              paymentStatus: true,
            },
          },
        },
      });

      if (!refund) {
        await tx.outboxEvent.update({
          where: { id: outboxEventId },
          data: {
            processedAt: completedAt,
            lastError: 'Associated refund record no longer exists',
          },
        });
        return false;
      }

      if (refund.status !== RefundStatus.pending) {
        await tx.outboxEvent.update({
          where: { id: outboxEventId },
          data: { processedAt: completedAt },
        });
        return false;
      }

      const gatewayResult = await this.paymentGateway.completeRefund(refundId);

      // Atomic status claim ensures concurrent sweepers never double-complete the same refund.
      const claimed = await tx.refund.updateMany({
        where: {
          id: refund.id,
          status: RefundStatus.pending,
        },
        data: {
          status: gatewayResult.status,
          providerRefundId: gatewayResult.providerRefundId,
          completedAt,
        },
      });

      if (claimed.count !== 1) {
        return false;
      }

      await tx.payment.update({
        where: { id: refund.paymentId },
        data: { status: PaymentStatus.refunded },
      });

      if (refund.orderId && refund.order) {
        await tx.order.update({
          where: { id: refund.orderId },
          data: {
            status: OrderStatus.refunded,
            paymentStatus: PaymentStatus.refunded,
            refundedAt: completedAt,
          },
        });

        await tx.orderStatusHistory.create({
          data: {
            storeId: refund.storeId,
            orderId: refund.orderId,
            fromStatus: refund.order.status,
            toStatus: OrderStatus.refunded,
            actorId: null,
            actorType: 'system',
            reason: 'Simulated demo refund completed after processing window',
          },
        });
      }

      await tx.paymentEvent.create({
        data: {
          storeId: refund.storeId,
          paymentId: refund.paymentId,
          providerEventId: gatewayResult.providerRefundId,
          eventType: gatewayResult.eventType,
          payload: gatewayResult.metadata as Prisma.InputJsonValue,
        },
      });

      await tx.outboxEvent.update({
        where: { id: outboxEventId },
        data: { processedAt: completedAt },
      });

      await this.auditService.record(
        {
          storeId: refund.storeId,
          actorId: null,
          action: 'order.demo_refund_completed',
          resourceType: 'refund',
          resourceId: refund.id,
          beforeData: {
            status: RefundStatus.pending,
            orderStatus: refund.order?.status ?? null,
          },
          afterData: {
            status: RefundStatus.succeeded,
            ...(refund.orderId && refund.order ? { orderStatus: OrderStatus.refunded } : {}),
            providerRefundId: gatewayResult.providerRefundId,
          },
        },
        tx,
      );

      return true;
    });
  }
}
