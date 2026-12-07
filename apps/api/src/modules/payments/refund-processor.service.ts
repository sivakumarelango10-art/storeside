import {
  forwardRef,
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
import { OutboxService } from '../outbox/outbox.service';
import { OutboxLease, StaleOutboxLeaseError } from '../outbox/outbox.types';
import { executeGatewayWithTimeout } from './gateway-execution';
import { PaymentGatewayRegistry } from './payment-gateway.registry';
import { PaymentObservabilityService } from './payment-observability.service';
import {
  CompleteRefundResult,
  PAYMENT_GATEWAY_TOKEN,
  PaymentGatewayProvider,
} from './payment-gateway.interface';
import { compareCurrencyAmounts, normalizeMoneyAmount, sumCurrencyAmounts } from './currency-money';
import { RefundLifecycleService } from './refund-lifecycle.service';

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
    @Optional()
    private readonly outboxService?: OutboxService,
    @Optional()
    private readonly observability?: PaymentObservabilityService,
    @Optional()
    private readonly gatewayRegistry?: PaymentGatewayRegistry,
    @Optional()
    @Inject(forwardRef(() => RefundLifecycleService))
    private readonly refundLifecycle?: RefundLifecycleService,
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
    options?: { ignoreBackoffSchedule?: boolean },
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

    let claimedLease: OutboxLease | null = null;
    if (this.outboxService) {
      const claimResult = await this.outboxService.claimEventById({
        eventId: existing.id,
        workerId: `refund-worker:${process.pid}`,
        ignoreNextAttemptAt: Boolean(options?.ignoreBackoffSchedule),
        now,
      });

      if (!claimResult.claimed) {
        if (claimResult.reason === 'already_processed') {
          return {
            outcome: 'already_processed',
            outboxEventId,
            refundId,
          };
        }
        if (claimResult.reason === 'not_found') {
          return {
            outcome: 'not_found',
            outboxEventId,
          };
        }
        if (claimResult.reason === 'not_due') {
          return {
            outcome: 'not_due',
            outboxEventId,
            refundId,
            nextAttemptAt: claimResult.nextAttemptAt?.toISOString(),
          } as ProcessRefundTaskResult;
        }
        return {
          outcome: 'locked',
          outboxEventId,
          refundId,
          retryAfterSeconds: 2,
          errorMessage:
            claimResult.reason === 'dead_lettered'
              ? 'Refund outbox event is dead-lettered and requires manual requeue'
              : 'Refund outbox event is currently locked by another worker',
        };
      }
      claimedLease = claimResult.lease;
      this.observability?.increment('outboxClaimed');
    }

    try {
      const transitioned = await this.completeSingleDemoRefund(
        existing.id,
        refundId,
        now,
        claimedLease,
      );
      if (transitioned) {
        this.observability?.increment('outboxCompleted');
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

      if (claimedLease && this.outboxService) {
        await this.outboxService.failClaimed(claimedLease, 'Concurrent worker contention', {
          now,
        });
      }

      return {
        outcome: 'locked',
        outboxEventId,
        refundId,
        retryAfterSeconds: 2,
        errorMessage: 'Refund outbox event is currently locked by another worker',
      };
    } catch (error: unknown) {
      if (error instanceof StaleOutboxLeaseError) {
        this.observability?.increment('outboxFencingConflicts');
        return {
          outcome: 'locked',
          outboxEventId,
          refundId,
          retryAfterSeconds: 2,
          errorMessage: error.message,
        };
      }

      const message = error instanceof Error ? error.message : 'Unknown refund worker error';
      if (claimedLease && this.outboxService) {
        const failOutcome = await this.outboxService.failClaimed(claimedLease, message, { now });
        this.observability?.increment(
          failOutcome.deadLettered ? 'outboxDeadLettered' : 'outboxRetried',
        );
        this.observability?.increment(
          failOutcome.deadLettered ? 'refundsFailed' : 'refundsRetried',
        );
        if (failOutcome.deadLettered) {
          await this.markRefundFailedAfterDlq(refundId, failOutcome.sanitizedError);
        }
      } else {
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
      if (this.outboxService) {
        const leases = await this.outboxService.claimPendingBatch({
          workerId: `refund-sweeper:${process.pid}`,
          aggregateType: 'refund',
          eventType: DEMO_REFUND_OUTBOX_EVENT,
          limit: 25,
          now,
        });

        for (const lease of leases) {
          const payload = (lease.payload ?? {}) as DemoRefundOutboxPayload;
          const processAfterMs = payload.processAfter ? Date.parse(payload.processAfter) : 0;
          if (Number.isFinite(processAfterMs) && processAfterMs > now.getTime()) {
            await this.prisma.outboxEvent.updateMany({
              where: {
                id: lease.id,
                claimToken: lease.claimToken,
                claimVersion: lease.claimVersion,
                processedAt: null,
              },
              data: {
                claimToken: null,
                claimExpiresAt: null,
                nextAttemptAt: new Date(processAfterMs),
              },
            });
            continue;
          }

          this.observability?.increment('outboxClaimed');
          const refundId = payload.refundId ?? lease.aggregateId;
          try {
            const transitioned = await this.completeSingleDemoRefund(
              lease.id,
              refundId,
              now,
              lease,
            );
            if (transitioned) {
              completedCount += 1;
              this.observability?.increment('outboxCompleted');
            }
          } catch (error: unknown) {
            if (error instanceof StaleOutboxLeaseError) {
              this.observability?.increment('outboxFencingConflicts');
              continue;
            }
            failedCount += 1;
            const message = error instanceof Error ? error.message : 'Unknown refund worker error';
            this.logger.error(`Failed processing demo refund outbox event ${lease.id}: ${message}`);
            const failOutcome = await this.outboxService.failClaimed(lease, message, { now });
            this.observability?.increment(
              failOutcome.deadLettered ? 'outboxDeadLettered' : 'outboxRetried',
            );
            this.observability?.increment(
              failOutcome.deadLettered ? 'refundsFailed' : 'refundsRetried',
            );
            if (failOutcome.deadLettered) {
              await this.markRefundFailedAfterDlq(refundId, failOutcome.sanitizedError);
            }
          }
        }
      } else {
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
    lease?: OutboxLease | null,
  ): Promise<boolean> {
    const previewRefund = await this.prisma.refund.findUnique({
      where: { id: refundId },
    });

    if (!previewRefund) {
      return this.prisma.$transaction(async (tx) => {
        const locked = await this.lockPendingOutboxEventRow(tx, outboxEventId);
        if (!locked) {
          return false;
        }
        if (lease && this.outboxService) {
          await this.outboxService.completeClaimed(tx, lease, completedAt);
        } else {
          await tx.outboxEvent.update({
            where: { id: outboxEventId },
            data: {
              processedAt: completedAt,
              lastError: 'Associated refund record no longer exists',
            },
          });
        }
        return false;
      });
    }

    if (previewRefund.status !== RefundStatus.pending) {
      return this.prisma.$transaction(async (tx) => {
        const locked = await this.lockPendingOutboxEventRow(tx, outboxEventId);
        if (!locked) {
          return false;
        }
        await this.completeOutboxRecord(tx, outboxEventId, completedAt, lease);
        return false;
      });
    }

    // Resolve and invoke gateway outside any database transaction.
    const gateway = this.resolveGatewayForRefund(previewRefund.provider);
    let gatewayResult: CompleteRefundResult | null = null;

    if (previewRefund.providerAttemptState === 'initiating') {
      const initResult = await executeGatewayWithTimeout(
        () =>
          gateway.initiateRefund({
            orderId:
              previewRefund.orderId ?? previewRefund.checkoutSessionId ?? previewRefund.paymentId,
            paymentId: previewRefund.paymentId,
            storeId: previewRefund.storeId,
            amount: normalizeMoneyAmount(Number(previewRefund.amount), previewRefund.currency),
            currency: previewRefund.currency,
            reason: previewRefund.reason,
            idempotencyKey: previewRefund.idempotencyKey ?? previewRefund.id,
          }),
        {
          provider: gateway.providerName,
          operationName: 'initiateRefund',
        },
      );

      if (initResult.initialStatus === RefundStatus.failed) {
        gatewayResult = {
          providerRefundId: initResult.providerRefundId ?? '',
          status: RefundStatus.failed,
          eventType: initResult.eventType,
          metadata: initResult.metadata,
        };
      } else if (initResult.initialStatus === RefundStatus.succeeded) {
        gatewayResult = {
          providerRefundId: initResult.providerRefundId ?? refundId,
          status: RefundStatus.succeeded,
          eventType: initResult.eventType,
          metadata: initResult.metadata,
        };
      } else {
        await this.prisma.$transaction(async (tx) => {
          await tx.refund.updateMany({
            where: { id: previewRefund.id, status: RefundStatus.pending },
            data: {
              providerAttemptState: 'queued',
              ...(initResult.providerRefundId
                ? { providerRefundId: initResult.providerRefundId }
                : {}),
            },
          });
          await tx.paymentEvent.create({
            data: {
              storeId: previewRefund.storeId,
              paymentId: previewRefund.paymentId,
              providerEventId: initResult.providerRefundId ?? null,
              eventType: initResult.eventType,
              payload: {
                refundId: previewRefund.id,
                amount: normalizeMoneyAmount(Number(previewRefund.amount), previewRefund.currency),
                currency: previewRefund.currency,
                ...initResult.metadata,
              } as Prisma.InputJsonValue,
            },
          });
        });
      }
    }

    if (!gatewayResult) {
      gatewayResult = await executeGatewayWithTimeout(() => gateway.completeRefund(refundId), {
        provider: gateway.providerName,
        operationName: 'completeRefund',
      });
    }

    const settledAsFailed = gatewayResult.status === RefundStatus.failed;
    const failureReason = settledAsFailed
      ? typeof gatewayResult.metadata?.['failureReason'] === 'string'
        ? gatewayResult.metadata['failureReason']
        : 'Gateway reported refund failure'
      : null;

    // Phase 3: short atomic DB transaction applies settlement and fences stale workers.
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
        await this.completeOutboxRecord(tx, outboxEventId, completedAt, lease);
        return false;
      }

      if (refund.status !== RefundStatus.pending) {
        await this.completeOutboxRecord(tx, outboxEventId, completedAt, lease);
        return false;
      }

      if (this.refundLifecycle) {
        const settled = await this.refundLifecycle.applyRefundSettlementInTx(tx, {
          refundId: refund.id,
          status: settledAsFailed ? 'failed' : 'succeeded',
          providerRefundId: gatewayResult.providerRefundId,
          failureReason,
          providerEventId: gatewayResult.providerRefundId,
          eventType: gatewayResult.eventType,
          metadata: gatewayResult.metadata,
          settledAt: completedAt,
        });
        if (!settled.transitioned) {
          return false;
        }
        await this.completeOutboxRecord(tx, outboxEventId, completedAt, lease);
        return true;
      }

      // Atomic status claim ensures concurrent sweepers never double-complete the same refund.
      const claimed = await tx.refund.updateMany({
        where: {
          id: refund.id,
          status: RefundStatus.pending,
        },
        data: {
          status: settledAsFailed ? RefundStatus.failed : RefundStatus.succeeded,
          providerAttemptState: settledAsFailed ? 'failed' : 'succeeded',
          providerRefundId: gatewayResult.providerRefundId,
          ...(settledAsFailed ? { failureReason } : { completedAt, failureReason: null }),
        },
      });

      if (claimed.count !== 1) {
        return false;
      }

      let resolvedTargetPaymentStatus: PaymentStatus | null = null;
      if (!settledAsFailed) {
        resolvedTargetPaymentStatus = await this.syncFallbackPaymentAndOrderTotalsInTx(
          tx,
          refund,
          completedAt,
        );
      }

      await tx.paymentEvent.create({
        data: {
          storeId: refund.storeId,
          paymentId: refund.paymentId,
          providerEventId: gatewayResult.providerRefundId,
          eventType: gatewayResult.eventType,
          payload: {
            refundId: refund.id,
            status: settledAsFailed ? RefundStatus.failed : RefundStatus.succeeded,
            ...gatewayResult.metadata,
          } as Prisma.InputJsonValue,
        },
      });

      await this.completeOutboxRecord(tx, outboxEventId, completedAt, lease);

      await this.auditService.record(
        {
          storeId: refund.storeId,
          actorId: null,
          action: settledAsFailed ? 'order.demo_refund_failed' : 'order.demo_refund_completed',
          resourceType: 'refund',
          resourceId: refund.id,
          beforeData: {
            status: RefundStatus.pending,
            orderStatus: refund.order?.status ?? null,
          },
          afterData: {
            status: settledAsFailed ? RefundStatus.failed : RefundStatus.succeeded,
            ...(resolvedTargetPaymentStatus === PaymentStatus.refunded &&
            refund.orderId &&
            refund.order
              ? { orderStatus: OrderStatus.refunded }
              : {}),
            providerRefundId: gatewayResult.providerRefundId,
            ...(failureReason ? { failureReason } : {}),
          },
        },
        tx,
      );

      this.observability?.increment(settledAsFailed ? 'refundsFailed' : 'refundsSucceeded');
      return true;
    });
  }

  private resolveGatewayForRefund(provider: string): PaymentGatewayProvider {
    const normalized = provider.trim().toLowerCase();
    if (this.gatewayRegistry) {
      return this.gatewayRegistry.getProvider(normalized);
    }
    if (normalized === this.paymentGateway.providerName.trim().toLowerCase()) {
      return this.paymentGateway;
    }
    throw new Error(
      `Unsupported payment provider "${provider}" for refund completion; refusing to route through ${this.paymentGateway.providerName}`,
    );
  }

  private async completeOutboxRecord(
    tx: Prisma.TransactionClient,
    outboxEventId: string,
    completedAt: Date,
    lease?: OutboxLease | null,
  ): Promise<void> {
    if (lease && this.outboxService) {
      await this.outboxService.completeClaimed(tx, lease, completedAt);
      return;
    }
    await tx.outboxEvent.update({
      where: { id: outboxEventId },
      data: { processedAt: completedAt },
    });
  }

  private async syncFallbackPaymentAndOrderTotalsInTx(
    tx: Prisma.TransactionClient,
    refund: {
      storeId: string;
      paymentId: string;
      orderId: string | null;
      amount: Prisma.Decimal | number;
      order: {
        id: string;
        storeId: string;
        status: OrderStatus;
        paymentStatus: PaymentStatus;
      } | null;
    },
    completedAt: Date,
  ): Promise<PaymentStatus> {
    const hasPaymentFindUnique =
      typeof (tx.payment as unknown as { findUnique?: unknown }).findUnique === 'function';
    const hasRefundFindMany =
      typeof (tx.refund as unknown as { findMany?: unknown }).findMany === 'function';

    let targetStatus: PaymentStatus = PaymentStatus.refunded;

    if (hasPaymentFindUnique && hasRefundFindMany) {
      const payment = await tx.payment.findUnique({ where: { id: refund.paymentId } });
      if (payment) {
        const succeededRefunds = await tx.refund.findMany({
          where: { paymentId: refund.paymentId, status: RefundStatus.succeeded },
          select: { amount: true },
        });
        const totalRefunded = sumCurrencyAmounts(
          succeededRefunds.map((item) => item.amount),
          payment.currency,
        );
        const capLimit = normalizeMoneyAmount(
          Number(payment.verifiedCapturedAmount ?? payment.amount),
          payment.currency,
        );
        targetStatus =
          (compareCurrencyAmounts(totalRefunded, capLimit, payment.currency) ?? -1) < 0
            ? PaymentStatus.partially_refunded
            : PaymentStatus.refunded;
      }
    }

    await tx.payment.update({
      where: { id: refund.paymentId },
      data: { status: targetStatus },
    });

    if (refund.orderId && refund.order) {
      const isFull = targetStatus === PaymentStatus.refunded;
      await tx.order.update({
        where: { id: refund.orderId },
        data: {
          paymentStatus: targetStatus,
          ...(isFull ? { status: OrderStatus.refunded, refundedAt: completedAt } : {}),
        },
      });
      if (isFull && refund.order.status !== OrderStatus.refunded) {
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
    }

    return targetStatus;
  }

  private async markRefundFailedAfterDlq(refundId: string, errorMessage: string): Promise<void> {
    if (this.refundLifecycle) {
      await this.refundLifecycle.markRefundFailedAfterDlq(refundId, errorMessage);
      return;
    }

    await this.prisma.$transaction(async (tx) => {
      const refund = await tx.refund.findUnique({
        where: { id: refundId },
      });
      if (!refund || refund.status !== RefundStatus.pending) {
        return;
      }
      await tx.refund.updateMany({
        where: { id: refund.id, status: RefundStatus.pending },
        data: {
          status: RefundStatus.failed,
          providerAttemptState: 'failed',
          failureReason: errorMessage.slice(0, 400),
        },
      });
      await tx.paymentEvent.create({
        data: {
          storeId: refund.storeId,
          paymentId: refund.paymentId,
          eventType: 'refund.dead_letter_failed',
          payload: {
            refundId: refund.id,
            failureReason: errorMessage.slice(0, 400),
          } as Prisma.InputJsonValue,
        },
      });
    });
  }
}
