import { ConflictException, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Payment, PaymentStatus, Prisma, Refund, RefundStatus } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { ValidatedEnv } from '../../config/env.validation';
import { PrismaService } from '../../database/prisma.service';
import { OutboxService } from '../outbox/outbox.service';
import { OutboxHealthSnapshot, OutboxLease, StaleOutboxLeaseError } from '../outbox/outbox.types';
import { amountsEqualForCurrency } from './currency-money';
import { executeGatewayWithTimeout, isRetryableGatewayError } from './gateway-execution';
import { createIdempotentPaymentEventInTx } from './payment-event.helper';
import { PaymentGatewayProvider } from './payment-gateway.interface';
import { PaymentGatewayRegistry } from './payment-gateway.registry';
import { PaymentMetricKey, PaymentObservabilityService } from './payment-observability.service';
import { PaymentRuntimeService } from './payment-runtime.service';
import { DEMO_REFUND_OUTBOX_EVENT } from './refund-processor.service';
import { PAYMENT_REFUND_OUTBOX_EVENT, RefundLifecycleService } from './refund-lifecycle.service';
import { WebhookIngestionService, WebhookIssueSummary } from './webhook-ingestion.service';

export const PAYMENT_RECONCILE_OUTBOX_EVENT = 'payment.reconcile';
export const REFUND_RECONCILE_OUTBOX_EVENT = 'refund.reconcile';

export interface StuckEntitiesSnapshot {
  generatedAt: string;
  thresholds: {
    paymentStalePendingMs: number;
    refundStalePendingMs: number;
  };
  stuckPendingPaymentsCount: number;
  stuckPendingRefundsCount: number;
  unprocessedWebhooksCount: number;
  webhookRecovery: {
    unmatchedPendingCount: number;
    retryScheduledCount: number;
    rejectedCount: number;
    deadLetteredCount: number;
  };
  recentWebhookIssues: WebhookIssueSummary[];
  outbox: OutboxHealthSnapshot;
  recentDeadLetterEvents: Array<{
    id: string;
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    attempts: number;
    lastError: string | null;
    deadLetteredAt: string | null;
  }>;
  reconciliation: {
    lastSuccessfulAt: string | null;
    lastDurationMs: number | null;
  };
  metrics: Record<PaymentMetricKey, number>;
}

export interface PaymentReconciliationSummary {
  executedAt: string;
  durationMs: number;
  skipped?: boolean;
  skipReason?: 'already_running' | 'database_not_configured';
  scannedStuckPayments: number;
  reconciledPaymentsCaptured: number;
  reconciledPaymentsFailed: number;
  retriedPayments: number;
  deadLetteredPayments: number;
  unsupportedPayments: number;
  scannedStuckRefunds: number;
  requeuedStuckRefunds: number;
  reconciledRefundsSucceeded: number;
  reconciledRefundsFailed: number;
  retriedRefunds: number;
  deadLetteredRefunds: number;
  unsupportedRefunds: number;
  processedPaymentOutbox: number;
  processedRefundOutbox: number;
  recoveredWebhooks: number;
  rejectedWebhooks: number;
  deadLetteredWebhooks: number;
  providerErrors: number;
  staleLeases: number;
  phaseErrors: string[];
}

interface DiscoverCandidateRow {
  id: string;
  storeId: string;
  provider: string;
  providerPaymentId?: string | null;
  providerRefundId?: string | null;
  providerAttemptState?: string | null;
  idempotencyKey?: string | null;
  orderId?: string | null;
  paymentId?: string;
  amount: Prisma.Decimal | number;
  currency: string;
  createdAt: Date;
}

function emptySummary(
  now: Date,
  durationMs = 0,
  extra?: Partial<PaymentReconciliationSummary>,
): PaymentReconciliationSummary {
  return {
    executedAt: now.toISOString(),
    durationMs,
    scannedStuckPayments: 0,
    reconciledPaymentsCaptured: 0,
    reconciledPaymentsFailed: 0,
    retriedPayments: 0,
    deadLetteredPayments: 0,
    unsupportedPayments: 0,
    scannedStuckRefunds: 0,
    requeuedStuckRefunds: 0,
    reconciledRefundsSucceeded: 0,
    reconciledRefundsFailed: 0,
    retriedRefunds: 0,
    deadLetteredRefunds: 0,
    unsupportedRefunds: 0,
    processedPaymentOutbox: 0,
    processedRefundOutbox: 0,
    recoveredWebhooks: 0,
    rejectedWebhooks: 0,
    deadLetteredWebhooks: 0,
    providerErrors: 0,
    staleLeases: 0,
    phaseErrors: [],
    ...extra,
  };
}

/**
 * Reconciles stuck payments, real/demo refunds, expired/dead-lettered outbox leases, and
 * recoverable webhooks using starvation-free outbox discovery, PostgreSQL `SKIP LOCKED` lease
 * claiming, per-item error isolation, exponential backoff with jitter, and redacted observability.
 */
@Injectable()
export class PaymentReconciliationService {
  private inFlightRun: Promise<PaymentReconciliationSummary> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly outboxService: OutboxService,
    private readonly paymentRuntime: PaymentRuntimeService,
    private readonly refundLifecycle: RefundLifecycleService,
    private readonly gatewayRegistry: PaymentGatewayRegistry,
    private readonly observability: PaymentObservabilityService,
    @Optional()
    private readonly configService?: ConfigService<ValidatedEnv, true>,
    @Optional()
    private readonly webhookIngestion?: WebhookIngestionService,
  ) {}

  getReconciliationPolicy(): {
    batchSize: number;
    maxBatches: number;
    maxAttempts: number;
    baseBackoffMs: number;
    maxBackoffMs: number;
    paymentStalePendingMs: number;
    refundStalePendingMs: number;
  } {
    const defaultMaxAttempts = this.outboxService.getDefaultMaxAttempts();
    const defaultBackoff = this.outboxService.getDefaultBackoffConfig();

    return {
      batchSize: this.configService?.get('PAYMENT_RECONCILE_BATCH_SIZE', { infer: true }) ?? 25,
      maxBatches: this.configService?.get('PAYMENT_RECONCILE_MAX_BATCHES', { infer: true }) ?? 5,
      maxAttempts:
        this.configService?.get('PAYMENT_RECONCILE_MAX_ATTEMPTS', { infer: true }) ??
        defaultMaxAttempts,
      baseBackoffMs:
        this.configService?.get('PAYMENT_RECONCILE_BACKOFF_BASE_MS', { infer: true }) ??
        defaultBackoff.baseMs,
      maxBackoffMs:
        this.configService?.get('PAYMENT_RECONCILE_BACKOFF_MAX_MS', { infer: true }) ??
        defaultBackoff.maxMs,
      paymentStalePendingMs:
        this.configService?.get('PAYMENT_STALE_PENDING_MS', { infer: true }) ?? 900_000,
      refundStalePendingMs:
        this.configService?.get('REFUND_STALE_PENDING_MS', { infer: true }) ?? 900_000,
    };
  }

  async getObservabilitySnapshot(nowOverride?: Date): Promise<StuckEntitiesSnapshot> {
    const now = nowOverride ?? new Date();
    const policy = this.getReconciliationPolicy();

    if (!this.prisma.isConfigured()) {
      return {
        generatedAt: now.toISOString(),
        thresholds: {
          paymentStalePendingMs: policy.paymentStalePendingMs,
          refundStalePendingMs: policy.refundStalePendingMs,
        },
        stuckPendingPaymentsCount: 0,
        stuckPendingRefundsCount: 0,
        unprocessedWebhooksCount: 0,
        webhookRecovery: {
          unmatchedPendingCount: 0,
          retryScheduledCount: 0,
          rejectedCount: 0,
          deadLetteredCount: 0,
        },
        recentWebhookIssues: [],
        outbox: await this.outboxService.getHealthSnapshot(now),
        recentDeadLetterEvents: [],
        reconciliation: this.observability.getReconciliationTelemetry(),
        metrics: this.observability.getMetrics(),
      };
    }

    const paymentCutoff = new Date(now.getTime() - policy.paymentStalePendingMs);
    const refundCutoff = new Date(now.getTime() - policy.refundStalePendingMs);

    const hasPaymentCount =
      typeof (this.prisma.payment as unknown as { count?: unknown }).count === 'function';
    const hasRefundCount =
      typeof (this.prisma.refund as unknown as { count?: unknown }).count === 'function';
    const hasWebhookCount =
      typeof (this.prisma.webhookEvent as unknown as { count?: unknown }).count === 'function';

    const [
      stuckPendingPaymentsCount,
      stuckPendingRefundsCount,
      unprocessedWebhooksCount,
      unmatchedPendingCount,
      retryScheduledCount,
      rejectedCount,
      deadLetteredCount,
      recentWebhookIssues,
      outbox,
      deadLetters,
    ] = await Promise.all([
      hasPaymentCount
        ? this.prisma.payment.count({
            where: {
              status: PaymentStatus.pending,
              createdAt: { lte: paymentCutoff },
            },
          })
        : Promise.resolve(0),
      hasRefundCount
        ? this.prisma.refund.count({
            where: {
              status: RefundStatus.pending,
              createdAt: { lte: refundCutoff },
            },
          })
        : Promise.resolve(0),
      hasWebhookCount
        ? this.prisma.webhookEvent.count({
            where: { processedAt: null },
          })
        : Promise.resolve(0),
      hasWebhookCount
        ? this.prisma.webhookEvent.count({
            where: { status: 'unmatched_pending' },
          })
        : Promise.resolve(0),
      hasWebhookCount
        ? this.prisma.webhookEvent.count({
            where: { status: 'retry_scheduled' },
          })
        : Promise.resolve(0),
      hasWebhookCount
        ? this.prisma.webhookEvent.count({
            where: { status: 'rejected' },
          })
        : Promise.resolve(0),
      hasWebhookCount
        ? this.prisma.webhookEvent.count({
            where: { status: 'dead_lettered' },
          })
        : Promise.resolve(0),
      this.webhookIngestion
        ? this.webhookIngestion.listWebhookIssues({ status: 'all_issues', limit: 20 })
        : Promise.resolve([]),
      this.outboxService.getHealthSnapshot(now),
      this.prisma.outboxEvent.findMany({
        where: {
          processedAt: null,
          deadLetteredAt: { not: null },
        },
        orderBy: { deadLetteredAt: 'desc' },
        take: 20,
        select: {
          id: true,
          aggregateType: true,
          aggregateId: true,
          eventType: true,
          attempts: true,
          lastError: true,
          deadLetteredAt: true,
        },
      }),
    ]);

    return {
      generatedAt: now.toISOString(),
      thresholds: {
        paymentStalePendingMs: policy.paymentStalePendingMs,
        refundStalePendingMs: policy.refundStalePendingMs,
      },
      stuckPendingPaymentsCount,
      stuckPendingRefundsCount,
      unprocessedWebhooksCount,
      webhookRecovery: {
        unmatchedPendingCount,
        retryScheduledCount,
        rejectedCount,
        deadLetteredCount,
      },
      recentWebhookIssues,
      outbox,
      recentDeadLetterEvents: deadLetters.map((item) => ({
        id: item.id,
        aggregateType: item.aggregateType,
        aggregateId: item.aggregateId,
        eventType: item.eventType,
        attempts: item.attempts,
        lastError: item.lastError,
        deadLetteredAt: item.deadLetteredAt?.toISOString() ?? null,
      })),
      reconciliation: this.observability.getReconciliationTelemetry(),
      metrics: this.observability.getMetrics(),
    };
  }

  runReconciliation(nowOverride?: Date): Promise<PaymentReconciliationSummary> {
    const now = nowOverride ?? new Date();
    if (!this.prisma.isConfigured()) {
      return Promise.resolve(
        emptySummary(now, 0, { skipped: true, skipReason: 'database_not_configured' }),
      );
    }
    if (this.inFlightRun) {
      return Promise.resolve(
        emptySummary(now, 0, { skipped: true, skipReason: 'already_running' }),
      );
    }

    const promise = this.executeReconciliationRun(now).finally(() => {
      if (this.inFlightRun === promise) {
        this.inFlightRun = null;
      }
    });
    this.inFlightRun = promise;
    return promise;
  }

  private async executeReconciliationRun(now: Date): Promise<PaymentReconciliationSummary> {
    const startedAtMs = Date.now();
    this.observability.increment('reconciliationRuns');

    const policy = this.getReconciliationPolicy();
    const paymentCutoff = new Date(now.getTime() - policy.paymentStalePendingMs);
    const refundCutoff = new Date(now.getTime() - policy.refundStalePendingMs);
    const summary = emptySummary(now);

    // 1. Outbox dispatches and webhook recovery run with isolated per-phase boundaries
    try {
      const paymentOutboxRes = await this.paymentRuntime.processPendingPaymentInitiateOutbox({
        now,
      });
      summary.processedPaymentOutbox = paymentOutboxRes.completed;
    } catch (error: unknown) {
      summary.phaseErrors.push(
        `payment_outbox: ${error instanceof Error ? error.message.slice(0, 180) : 'Unknown error'}`,
      );
    }

    try {
      const refundOutboxRes = await this.refundLifecycle.processPendingRefundOutbox({ now });
      summary.processedRefundOutbox = refundOutboxRes.completed;
    } catch (error: unknown) {
      summary.phaseErrors.push(
        `refund_outbox: ${error instanceof Error ? error.message.slice(0, 180) : 'Unknown error'}`,
      );
    }

    if (this.webhookIngestion) {
      try {
        const webhookRecoveryRes = await this.webhookIngestion.processPendingWebhookRecoveries({
          now,
        });
        summary.recoveredWebhooks = webhookRecoveryRes.recovered;
        summary.rejectedWebhooks = webhookRecoveryRes.rejected;
        summary.deadLetteredWebhooks = webhookRecoveryRes.deadLettered;
        summary.staleLeases += webhookRecoveryRes.fencingConflicts;
      } catch (error: unknown) {
        summary.phaseErrors.push(
          `webhook_recovery: ${error instanceof Error ? error.message.slice(0, 180) : 'Unknown error'}`,
        );
      }
    }

    // 2. Discover stuck payments & refunds without starvation (advisory-locked per cluster)
    try {
      const discovered = await this.discoverAndEnqueueStuckEntities(now, {
        paymentCutoff,
        refundCutoff,
        batchSize: policy.batchSize,
      });
      summary.requeuedStuckRefunds += discovered.requeuedDispatchRefunds;
    } catch (error: unknown) {
      summary.phaseErrors.push(
        `discovery: ${error instanceof Error ? error.message.slice(0, 180) : 'Unknown error'}`,
      );
    }

    // 3. Reconcile due stuck payment jobs via FOR UPDATE SKIP LOCKED outbox leases
    try {
      const payStats = await this.processReconciliationBatchLoop(
        PAYMENT_RECONCILE_OUTBOX_EVENT,
        'payment',
        policy,
        now,
        (lease) => this.executePaymentReconcileLease(lease, now, policy),
      );
      summary.scannedStuckPayments = payStats.claimed;
      summary.reconciledPaymentsCaptured = payStats.succeeded;
      summary.reconciledPaymentsFailed = payStats.providerSettledFailed;
      summary.retriedPayments = payStats.retried;
      summary.deadLetteredPayments = payStats.deadLettered;
      summary.unsupportedPayments = payStats.unsupported;
      summary.providerErrors += payStats.providerErrors;
      summary.staleLeases += payStats.staleLeases;
    } catch (error: unknown) {
      summary.phaseErrors.push(
        `payment_reconcile: ${error instanceof Error ? error.message.slice(0, 180) : 'Unknown error'}`,
      );
    }

    // 4. Reconcile due stuck refund jobs (every registered provider, never routing real providers to demo)
    try {
      const rfdStats = await this.processReconciliationBatchLoop(
        REFUND_RECONCILE_OUTBOX_EVENT,
        'refund',
        policy,
        now,
        (lease) => this.executeRefundReconcileLease(lease, now, policy),
      );
      summary.scannedStuckRefunds = rfdStats.claimed;
      summary.reconciledRefundsSucceeded = rfdStats.succeeded;
      summary.reconciledRefundsFailed = rfdStats.providerSettledFailed;
      summary.retriedRefunds = rfdStats.retried;
      summary.deadLetteredRefunds = rfdStats.deadLettered;
      summary.unsupportedRefunds = rfdStats.unsupported;
      summary.requeuedStuckRefunds += rfdStats.requeued;
      summary.providerErrors += rfdStats.providerErrors;
      summary.staleLeases += rfdStats.staleLeases;
    } catch (error: unknown) {
      summary.phaseErrors.push(
        `refund_reconcile: ${error instanceof Error ? error.message.slice(0, 180) : 'Unknown error'}`,
      );
    }

    summary.durationMs = Math.max(0, Date.now() - startedAtMs);
    this.observability.recordReconciliationRun(
      summary.durationMs,
      now,
      summary.phaseErrors.length === 0,
    );

    this.observability.logEvent(
      summary.phaseErrors.length > 0 ? 'warn' : 'log',
      'payment.reconciliation_completed',
      summary as unknown as Record<string, unknown>,
    );
    return summary;
  }

  private async discoverAndEnqueueStuckEntities(
    now: Date,
    params: { paymentCutoff: Date; refundCutoff: Date; batchSize: number },
  ): Promise<{
    lockAcquired: boolean;
    discoveredPayments: number;
    discoveredRefunds: number;
    requeuedDispatchRefunds: number;
  }> {
    return this.prisma.$transaction(async (tx) => {
      const rawTx = tx as unknown as {
        $queryRaw?: <T = unknown>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T>;
      };
      if (typeof rawTx.$queryRaw === 'function') {
        const lockRows = await rawTx.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(hashtext('storeside:payment_reconcile:discover')) AS locked
        `;
        if (Array.isArray(lockRows) && lockRows[0] && lockRows[0].locked === false) {
          return {
            lockAcquired: false,
            discoveredPayments: 0,
            discoveredRefunds: 0,
            requeuedDispatchRefunds: 0,
          };
        }
      }

      const stuckPayments = await this.findUnqueuedStuckPaymentsInTx(
        tx,
        params.paymentCutoff,
        params.batchSize,
      );
      let discoveredPayments = 0;
      for (const payment of stuckPayments) {
        const res = await this.outboxService.enqueue(tx, {
          storeId: payment.storeId,
          aggregateType: 'payment',
          aggregateId: payment.id,
          eventType: PAYMENT_RECONCILE_OUTBOX_EVENT,
          nextAttemptAt: now,
          payload: {
            paymentId: payment.id,
            provider: payment.provider,
          },
        });
        if (res.created) {
          discoveredPayments += 1;
          this.observability.increment('outboxEnqueued');
        }
      }

      const stuckRefunds = await this.findUnqueuedStuckRefundsInTx(
        tx,
        params.refundCutoff,
        params.batchSize,
      );
      let discoveredRefunds = 0;
      let requeuedDispatchRefunds = 0;

      for (const refund of stuckRefunds) {
        if (refund.providerAttemptState === 'initiating' && !refund.providerRefundId) {
          const hasOutboxFindFirst =
            typeof (tx.outboxEvent as unknown as { findFirst?: unknown }).findFirst === 'function';
          const activeDispatch = hasOutboxFindFirst
            ? await tx.outboxEvent.findFirst({
                where: {
                  aggregateType: 'refund',
                  aggregateId: refund.id,
                  processedAt: null,
                  deadLetteredAt: null,
                },
                select: { id: true },
              })
            : null;
          if (!activeDispatch && this.gatewayRegistry.hasProvider(refund.provider)) {
            const gateway = this.gatewayRegistry.getProvider(refund.provider);
            const isRealOnDemo =
              refund.provider.trim().toLowerCase() !== 'demo' && gateway.isSimulatedDemo;
            if (!isRealOnDemo) {
              await this.outboxService.enqueue(tx, {
                storeId: refund.storeId,
                aggregateType: 'refund',
                aggregateId: refund.id,
                eventType: gateway.isSimulatedDemo
                  ? DEMO_REFUND_OUTBOX_EVENT
                  : PAYMENT_REFUND_OUTBOX_EVENT,
                nextAttemptAt: now,
                payload: {
                  orderId: refund.orderId ?? undefined,
                  paymentId: refund.paymentId,
                  refundId: refund.id,
                  storeId: refund.storeId,
                  provider: refund.provider,
                  recoveredByReconciler: true,
                  ...(gateway.isSimulatedDemo ? { processAfter: now.toISOString() } : {}),
                },
              });
              requeuedDispatchRefunds += 1;
              this.observability.increment('outboxEnqueued');
              continue;
            }
          }
        }

        const res = await this.outboxService.enqueue(tx, {
          storeId: refund.storeId,
          aggregateType: 'refund',
          aggregateId: refund.id,
          eventType: REFUND_RECONCILE_OUTBOX_EVENT,
          nextAttemptAt: now,
          payload: {
            refundId: refund.id,
            paymentId: refund.paymentId,
            provider: refund.provider,
          },
        });
        if (res.created) {
          discoveredRefunds += 1;
          this.observability.increment('outboxEnqueued');
        }
      }

      return {
        lockAcquired: true,
        discoveredPayments,
        discoveredRefunds,
        requeuedDispatchRefunds,
      };
    });
  }

  private async findUnqueuedStuckPaymentsInTx(
    tx: Prisma.TransactionClient,
    paymentCutoff: Date,
    batchSize: number,
  ): Promise<DiscoverCandidateRow[]> {
    const rawTx = tx as unknown as {
      $queryRaw?: <T = unknown>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T>;
    };

    if (typeof rawTx.$queryRaw === 'function') {
      const rows = await rawTx.$queryRaw<DiscoverCandidateRow[]>`
        SELECT
          p.id,
          p.store_id AS "storeId",
          p.provider,
          p.provider_payment_id AS "providerPaymentId",
          p.amount,
          p.currency,
          p.created_at AS "createdAt"
        FROM public.payments p
        WHERE p.status = 'pending'::public.payment_status
          AND p.created_at <= ${paymentCutoff}::timestamptz
          AND NOT EXISTS (
            SELECT 1
            FROM public.outbox_events o
            WHERE o.aggregate_type = 'payment'
              AND o.aggregate_id = p.id
              AND o.event_type = ${PAYMENT_RECONCILE_OUTBOX_EVENT}
              AND o.processed_at IS NULL
          )
        ORDER BY p.created_at ASC, p.id ASC
        LIMIT ${batchSize}
      `;
      return Array.isArray(rows) ? rows : [];
    }

    const hasPaymentFindMany =
      typeof (tx.payment as unknown as { findMany?: unknown }).findMany === 'function';
    if (!hasPaymentFindMany) {
      return [];
    }

    const existingJobs = await tx.outboxEvent.findMany({
      where: {
        aggregateType: 'payment',
        eventType: PAYMENT_RECONCILE_OUTBOX_EVENT,
        processedAt: null,
      },
      select: { aggregateId: true },
    });
    const trackedIds = new Set(existingJobs.map((j) => j.aggregateId));

    const candidates = await tx.payment.findMany({
      where: {
        status: PaymentStatus.pending,
        createdAt: { lte: paymentCutoff },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: Math.max(100, batchSize * 8),
    });

    return candidates
      .filter((p) => !trackedIds.has(p.id))
      .sort((a, b) => {
        const dt = a.createdAt.getTime() - b.createdAt.getTime();
        return dt !== 0 ? dt : a.id.localeCompare(b.id);
      })
      .slice(0, batchSize);
  }

  private async findUnqueuedStuckRefundsInTx(
    tx: Prisma.TransactionClient,
    refundCutoff: Date,
    batchSize: number,
  ): Promise<DiscoverCandidateRow[]> {
    const rawTx = tx as unknown as {
      $queryRaw?: <T = unknown>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T>;
    };

    if (typeof rawTx.$queryRaw === 'function') {
      const rows = await rawTx.$queryRaw<DiscoverCandidateRow[]>`
        SELECT
          r.id,
          r.store_id AS "storeId",
          r.provider,
          r.provider_refund_id AS "providerRefundId",
          r.provider_attempt_state AS "providerAttemptState",
          r.idempotency_key AS "idempotencyKey",
          r.order_id AS "orderId",
          r.payment_id AS "paymentId",
          r.amount,
          r.currency,
          r.created_at AS "createdAt"
        FROM public.refunds r
        WHERE r.status = 'pending'::public.refund_status
          AND r.created_at <= ${refundCutoff}::timestamptz
          AND r.idempotency_key IS NOT NULL
          AND (r.provider_attempt_state IS NULL OR r.provider_attempt_state <> 'legacy_pending_unverified')
          AND NOT EXISTS (
            SELECT 1
            FROM public.outbox_events o
            WHERE o.aggregate_type = 'refund'
              AND o.aggregate_id = r.id
              AND o.event_type = ${REFUND_RECONCILE_OUTBOX_EVENT}
              AND o.processed_at IS NULL
          )
        ORDER BY r.created_at ASC, r.id ASC
        LIMIT ${batchSize}
      `;
      return Array.isArray(rows) ? rows : [];
    }

    const hasRefundFindMany =
      typeof (tx.refund as unknown as { findMany?: unknown }).findMany === 'function';
    if (!hasRefundFindMany) {
      return [];
    }

    const existingJobs = await tx.outboxEvent.findMany({
      where: {
        aggregateType: 'refund',
        eventType: REFUND_RECONCILE_OUTBOX_EVENT,
        processedAt: null,
      },
      select: { aggregateId: true },
    });
    const trackedIds = new Set(existingJobs.map((j) => j.aggregateId));

    const candidates = await tx.refund.findMany({
      where: {
        status: RefundStatus.pending,
        createdAt: { lte: refundCutoff },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: Math.max(100, batchSize * 8),
    });

    return candidates
      .filter(
        (r) =>
          !trackedIds.has(r.id) &&
          Boolean(r.idempotencyKey) &&
          r.providerAttemptState !== 'legacy_pending_unverified',
      )
      .sort((a, b) => {
        const dt = a.createdAt.getTime() - b.createdAt.getTime();
        return dt !== 0 ? dt : a.id.localeCompare(b.id);
      })
      .slice(0, batchSize);
  }

  private async processReconciliationBatchLoop(
    eventType: string,
    aggregateType: 'payment' | 'refund',
    policy: ReturnType<PaymentReconciliationService['getReconciliationPolicy']>,
    now: Date,
    executeItem: (lease: OutboxLease) => Promise<{
      outcome:
        | 'succeeded'
        | 'provider_failed'
        | 'retried'
        | 'dead_lettered'
        | 'unsupported'
        | 'requeued'
        | 'already_settled';
      providerError?: boolean;
    }>,
  ): Promise<{
    claimed: number;
    succeeded: number;
    providerSettledFailed: number;
    retried: number;
    deadLettered: number;
    unsupported: number;
    requeued: number;
    providerErrors: number;
    staleLeases: number;
  }> {
    let claimed = 0;
    let succeeded = 0;
    let providerSettledFailed = 0;
    let retried = 0;
    let deadLettered = 0;
    let unsupported = 0;
    let requeued = 0;
    let providerErrors = 0;
    let staleLeases = 0;

    const seenIdsThisRun = new Set<string>();

    for (let batchIdx = 0; batchIdx < policy.maxBatches; batchIdx += 1) {
      const leases = await this.outboxService.claimPendingBatch({
        workerId: `payment-reconcile-worker:${process.pid}`,
        aggregateType,
        eventType,
        limit: policy.batchSize,
        now,
      });

      const freshLeases = leases.filter((l) => !seenIdsThisRun.has(l.id));
      if (freshLeases.length === 0) {
        break;
      }

      for (const lease of freshLeases) {
        seenIdsThisRun.add(lease.id);
        claimed += 1;
        this.observability.increment('outboxClaimed');
        try {
          const itemRes = await executeItem(lease);
          if (itemRes.providerError) {
            providerErrors += 1;
          }
          switch (itemRes.outcome) {
            case 'succeeded':
              succeeded += 1;
              this.observability.increment('outboxCompleted');
              break;
            case 'provider_failed':
              providerSettledFailed += 1;
              this.observability.increment('outboxCompleted');
              break;
            case 'requeued':
              requeued += 1;
              this.observability.increment('outboxCompleted');
              break;
            case 'already_settled':
              this.observability.increment('outboxCompleted');
              break;
            case 'retried':
              retried += 1;
              this.observability.increment('outboxRetried');
              break;
            case 'dead_lettered':
              deadLettered += 1;
              this.observability.increment('outboxDeadLettered');
              break;
            case 'unsupported':
              unsupported += 1;
              this.observability.increment('outboxDeadLettered');
              break;
          }
        } catch (error: unknown) {
          if (error instanceof StaleOutboxLeaseError) {
            staleLeases += 1;
            this.observability.increment('outboxFencingConflicts');
            this.observability.increment('reconciliationStaleLeases');
            continue;
          }

          providerErrors += 1;
          this.observability.increment('reconciliationProviderErrors');
          const retryable = isRetryableGatewayError(error);
          const failRes = await this.outboxService.failClaimed(lease, error, {
            retryable,
            maxAttempts: policy.maxAttempts,
            baseBackoffMs: policy.baseBackoffMs,
            maxBackoffMs: policy.maxBackoffMs,
            jitterRatio: 0.1,
            now,
          });
          if (!failRes.updated) {
            staleLeases += 1;
            this.observability.increment('outboxFencingConflicts');
            this.observability.increment('reconciliationStaleLeases');
            continue;
          }
          if (failRes.deadLettered) {
            deadLettered += 1;
            this.observability.increment('outboxDeadLettered');
            this.observability.increment(
              aggregateType === 'payment'
                ? 'paymentsReconciliationFailed'
                : 'refundsReconciliationFailed',
            );
          } else {
            retried += 1;
            this.observability.increment('outboxRetried');
          }
        }
      }

      if (leases.length < policy.batchSize) {
        break;
      }
    }

    return {
      claimed,
      succeeded,
      providerSettledFailed,
      retried,
      deadLettered,
      unsupported,
      requeued,
      providerErrors,
      staleLeases,
    };
  }

  private async executePaymentReconcileLease(
    lease: OutboxLease,
    now: Date,
    policy: ReturnType<PaymentReconciliationService['getReconciliationPolicy']>,
  ): Promise<{
    outcome:
      | 'succeeded'
      | 'provider_failed'
      | 'retried'
      | 'dead_lettered'
      | 'unsupported'
      | 'already_settled';
    providerError?: boolean;
  }> {
    const payment = await this.prisma.payment.findUnique({ where: { id: lease.aggregateId } });
    if (!payment || payment.status !== PaymentStatus.pending) {
      await this.prisma.$transaction((tx) => this.outboxService.completeClaimed(tx, lease, now));
      return { outcome: 'already_settled' };
    }

    if (!this.gatewayRegistry.hasProvider(payment.provider)) {
      await this.recordUnsupportedPaymentReconciliation(
        payment,
        lease,
        `Provider "${payment.provider}" is not registered`,
        policy,
        now,
      );
      return { outcome: 'unsupported', providerError: true };
    }

    const gateway = this.gatewayRegistry.getProvider(payment.provider);
    if (payment.provider.trim().toLowerCase() !== 'demo' && gateway.isSimulatedDemo) {
      await this.recordUnsupportedPaymentReconciliation(
        payment,
        lease,
        `Refusing to route real payment provider "${payment.provider}" through demo adapter`,
        policy,
        now,
      );
      return { outcome: 'unsupported', providerError: true };
    }

    if (typeof gateway.fetchPaymentStatus !== 'function' || !payment.providerPaymentId) {
      const reason = !payment.providerPaymentId
        ? `Payment missing providerPaymentId for "${payment.provider}" status polling`
        : `Provider "${payment.provider}" does not support fetchPaymentStatus reconciliation`;
      await this.recordUnsupportedPaymentReconciliation(payment, lease, reason, policy, now);
      return { outcome: 'unsupported' };
    }

    let statusRes;
    try {
      statusRes = await executeGatewayWithTimeout(
        () => gateway.fetchPaymentStatus!(payment.providerPaymentId!),
        {
          provider: gateway.providerName,
          operationName: 'fetchPaymentStatus',
        },
      );
    } catch (error: unknown) {
      this.observability.increment('reconciliationProviderErrors');
      const retryable = isRetryableGatewayError(error);
      const failRes = await this.outboxService.failClaimed(lease, error, {
        retryable,
        maxAttempts: policy.maxAttempts,
        baseBackoffMs: policy.baseBackoffMs,
        maxBackoffMs: policy.maxBackoffMs,
        jitterRatio: 0.1,
        now,
      });
      if (!failRes.updated) {
        throw new StaleOutboxLeaseError(lease.id, lease.claimVersion);
      }
      if (failRes.deadLettered) {
        this.observability.increment('paymentsReconciliationFailed');
        return { outcome: 'dead_lettered', providerError: true };
      }
      return { outcome: 'retried', providerError: true };
    }

    if (statusRes.state === 'captured' && statusRes.verifiedAmount && statusRes.verifiedCurrency) {
      const captureRes = await this.prisma.$transaction(async (tx) => {
        const res = await this.paymentRuntime.markPaymentCapturedVerifiedInTx(tx, {
          paymentId: payment.id,
          provider: payment.provider,
          providerPaymentId: statusRes.providerPaymentId,
          verifiedAmount: statusRes.verifiedAmount!,
          verifiedCurrency: statusRes.verifiedCurrency!,
          captureSource: gateway.isSimulatedDemo ? 'demo_simulated' : 'reconciliation',
          capturedAt: statusRes.capturedAt ?? now,
          eventType: 'payment.reconciled_capture',
          providerEventId: `reconcile:${lease.id}:${statusRes.providerPaymentId}`,
        });
        await this.outboxService.completeClaimed(tx, lease, now);
        return res;
      });

      if (captureRes.outcome === 'captured') {
        this.observability.increment('paymentsReconciled');
        return { outcome: 'succeeded' };
      }
      if (captureRes.outcome === 'conflict_quarantined') {
        this.observability.increment('paymentsReconciliationFailed');
        return { outcome: 'dead_lettered', providerError: true };
      }
      return { outcome: 'already_settled' };
    }

    if (statusRes.state === 'failed' || statusRes.state === 'cancelled') {
      const failRes = await this.prisma.$transaction(async (tx) => {
        const res = await this.paymentRuntime.markPaymentFailedInTx(tx, {
          paymentId: payment.id,
          eventType: `payment.reconciled_${statusRes.state}`,
          providerEventId: `reconcile:${lease.id}:${statusRes.state}`,
          reason: statusRes.failureReason,
          cancelled: statusRes.state === 'cancelled',
        });
        await this.outboxService.completeClaimed(tx, lease, now);
        return res;
      });
      if (failRes.transitioned) {
        this.observability.increment('paymentsReconciled');
        return { outcome: 'provider_failed' };
      }
      return { outcome: 'already_settled' };
    }

    // Still pending or unknown at provider -> reschedule with backoff without mutating payment status
    const reschedule = await this.outboxService.failClaimed(
      lease,
      new Error(`Payment ${payment.id} still "${statusRes.state}" at provider`),
      {
        retryable: true,
        maxAttempts: policy.maxAttempts,
        baseBackoffMs: policy.baseBackoffMs,
        maxBackoffMs: policy.maxBackoffMs,
        jitterRatio: 0.1,
        now,
      },
    );
    if (!reschedule.updated) {
      throw new StaleOutboxLeaseError(lease.id, lease.claimVersion);
    }
    return { outcome: reschedule.deadLettered ? 'dead_lettered' : 'retried' };
  }

  private async executeRefundReconcileLease(
    lease: OutboxLease,
    now: Date,
    policy: ReturnType<PaymentReconciliationService['getReconciliationPolicy']>,
  ): Promise<{
    outcome:
      | 'succeeded'
      | 'provider_failed'
      | 'retried'
      | 'dead_lettered'
      | 'unsupported'
      | 'requeued'
      | 'already_settled';
    providerError?: boolean;
  }> {
    const refund = await this.prisma.refund.findUnique({ where: { id: lease.aggregateId } });
    if (!refund || refund.status !== RefundStatus.pending) {
      await this.prisma.$transaction((tx) => this.outboxService.completeClaimed(tx, lease, now));
      return { outcome: 'already_settled' };
    }

    if (!refund.idempotencyKey || refund.providerAttemptState === 'legacy_pending_unverified') {
      await this.prisma.$transaction((tx) => this.outboxService.completeClaimed(tx, lease, now));
      return { outcome: 'already_settled' };
    }

    if (!this.gatewayRegistry.hasProvider(refund.provider)) {
      await this.recordUnsupportedRefundReconciliation(
        refund,
        lease,
        `Provider "${refund.provider}" is not registered`,
        policy,
        now,
      );
      return { outcome: 'unsupported', providerError: true };
    }

    const gateway: PaymentGatewayProvider = this.gatewayRegistry.getProvider(refund.provider);
    if (refund.provider.trim().toLowerCase() !== 'demo' && gateway.isSimulatedDemo) {
      await this.recordUnsupportedRefundReconciliation(
        refund,
        lease,
        `Refusing to route real refund provider "${refund.provider}" through demo adapter`,
        policy,
        now,
      );
      return { outcome: 'unsupported', providerError: true };
    }

    if (typeof gateway.fetchRefundStatus !== 'function') {
      if (refund.providerAttemptState === 'initiating' && !refund.providerRefundId) {
        await this.prisma.$transaction(async (tx) => {
          await this.outboxService.enqueue(tx, {
            storeId: refund.storeId,
            aggregateType: 'refund',
            aggregateId: refund.id,
            eventType: gateway.isSimulatedDemo
              ? DEMO_REFUND_OUTBOX_EVENT
              : PAYMENT_REFUND_OUTBOX_EVENT,
            nextAttemptAt: now,
            payload: {
              orderId: refund.orderId ?? undefined,
              paymentId: refund.paymentId,
              refundId: refund.id,
              storeId: refund.storeId,
              provider: refund.provider,
              recoveredByReconciler: true,
              ...(gateway.isSimulatedDemo ? { processAfter: now.toISOString() } : {}),
            },
          });
          await this.outboxService.completeClaimed(tx, lease, now);
        });
        return { outcome: 'requeued' };
      }

      await this.recordUnsupportedRefundReconciliation(
        refund,
        lease,
        `Provider "${refund.provider}" does not support fetchRefundStatus reconciliation`,
        policy,
        now,
      );
      return { outcome: 'unsupported' };
    }

    let polled;
    try {
      polled = await executeGatewayWithTimeout(
        () =>
          gateway.fetchRefundStatus!({
            refundId: refund.id,
            providerRefundId: refund.providerRefundId,
            idempotencyKey: refund.idempotencyKey,
            amount: Number(refund.amount),
            currency: refund.currency,
          }),
        {
          provider: gateway.providerName,
          operationName: 'fetchRefundStatus',
        },
      );
    } catch (error: unknown) {
      this.observability.increment('reconciliationProviderErrors');
      const retryable = isRetryableGatewayError(error);
      const failRes = await this.outboxService.failClaimed(lease, error, {
        retryable,
        maxAttempts: policy.maxAttempts,
        baseBackoffMs: policy.baseBackoffMs,
        maxBackoffMs: policy.maxBackoffMs,
        jitterRatio: 0.1,
        now,
      });
      if (!failRes.updated) {
        throw new StaleOutboxLeaseError(lease.id, lease.claimVersion);
      }
      if (failRes.deadLettered) {
        this.observability.increment('refundsReconciliationFailed');
        return { outcome: 'dead_lettered', providerError: true };
      }
      return { outcome: 'retried', providerError: true };
    }

    if (polled.state === 'succeeded') {
      const verifiedProviderRefundId = polled.providerRefundId ?? refund.providerRefundId;
      if (!verifiedProviderRefundId) {
        await this.recordUnsupportedRefundReconciliation(
          refund,
          lease,
          'Provider refund succeeded status lacked verified providerRefundId',
          policy,
          now,
        );
        return { outcome: 'dead_lettered', providerError: true };
      }

      if (
        refund.providerRefundId &&
        polled.providerRefundId &&
        refund.providerRefundId !== polled.providerRefundId
      ) {
        await this.recordRefundConsistencyConflict(
          refund,
          lease,
          'refund.reconciliation_provider_id_mismatch',
          {
            refundId: refund.id,
            expectedProviderRefundId: refund.providerRefundId,
            incomingProviderRefundId: polled.providerRefundId,
          },
          policy,
          now,
        );
        return { outcome: 'dead_lettered', providerError: true };
      }

      const verifiedCurrency = polled.verifiedCurrency?.trim().toUpperCase() ?? null;
      if (!verifiedCurrency || verifiedCurrency !== refund.currency.toUpperCase()) {
        await this.recordRefundConsistencyConflict(
          refund,
          lease,
          'refund.reconciliation_currency_mismatch',
          {
            refundId: refund.id,
            expectedCurrency: refund.currency,
            verifiedCurrency,
          },
          policy,
          now,
        );
        return { outcome: 'dead_lettered', providerError: true };
      }

      if (
        polled.verifiedAmount === null ||
        !amountsEqualForCurrency(polled.verifiedAmount, refund.amount, refund.currency)
      ) {
        await this.recordRefundConsistencyConflict(
          refund,
          lease,
          'refund.reconciliation_amount_mismatch',
          {
            refundId: refund.id,
            expectedAmount: Number(refund.amount),
            verifiedAmount: polled.verifiedAmount,
          },
          policy,
          now,
        );
        return { outcome: 'dead_lettered', providerError: true };
      }

      const settled = await this.prisma.$transaction(async (tx) => {
        const res = await this.refundLifecycle.applyRefundSettlementInTx(tx, {
          refundId: refund.id,
          status: 'succeeded',
          providerRefundId: verifiedProviderRefundId,
          providerEventId: `reconcile:${lease.id}:${verifiedProviderRefundId}`,
          eventType: 'refund.reconciled_succeeded',
          metadata: { reconciliationOutboxId: lease.id },
          settledAt: polled.settledAt ?? now,
        });
        await this.outboxService.completeClaimed(tx, lease, now);
        return res;
      });

      if (settled.transitioned) {
        this.observability.increment('refundsReconciled');
        return { outcome: 'succeeded' };
      }
      return { outcome: 'already_settled' };
    }

    if (polled.state === 'failed' || polled.state === 'cancelled') {
      const settled = await this.prisma.$transaction(async (tx) => {
        const res = await this.refundLifecycle.applyRefundSettlementInTx(tx, {
          refundId: refund.id,
          status: 'failed',
          failureOutcomeState: polled.state === 'cancelled' ? 'cancelled' : 'failed',
          providerRefundId: polled.providerRefundId ?? refund.providerRefundId,
          failureReason:
            polled.failureReason ??
            (polled.state === 'cancelled' ? 'Provider refund cancelled' : 'Provider refund failed'),
          providerEventId: `reconcile:${lease.id}:${polled.state}`,
          eventType: `refund.reconciled_${polled.state}`,
          metadata: { reconciliationOutboxId: lease.id },
          settledAt: polled.settledAt ?? now,
        });
        await this.outboxService.completeClaimed(tx, lease, now);
        return res;
      });

      if (settled.transitioned) {
        this.observability.increment('refundsReconciled');
        return { outcome: 'provider_failed' };
      }
      return { outcome: 'already_settled' };
    }

    const reschedule = await this.outboxService.failClaimed(
      lease,
      new Error(`Refund ${refund.id} still "${polled.state}" at provider`),
      {
        retryable: true,
        maxAttempts: policy.maxAttempts,
        baseBackoffMs: policy.baseBackoffMs,
        maxBackoffMs: policy.maxBackoffMs,
        jitterRatio: 0.1,
        now,
      },
    );
    if (!reschedule.updated) {
      throw new StaleOutboxLeaseError(lease.id, lease.claimVersion);
    }
    return { outcome: reschedule.deadLettered ? 'dead_lettered' : 'retried' };
  }

  private async recordUnsupportedPaymentReconciliation(
    payment: Payment,
    lease: OutboxLease,
    reason: string,
    policy: ReturnType<PaymentReconciliationService['getReconciliationPolicy']>,
    now: Date,
  ): Promise<void> {
    await this.prisma.$transaction((tx) =>
      createIdempotentPaymentEventInTx(tx, {
        storeId: payment.storeId,
        paymentId: payment.id,
        providerEventId: lease.id,
        eventType: 'payment.reconciliation_unsupported',
        dedupeKey: `payment_reconcile_unsupported:${payment.id}:${payment.provider}`,
        payload: {
          paymentId: payment.id,
          provider: payment.provider,
          outcome: 'unsupported',
          reason,
        } as Prisma.InputJsonValue,
      }),
    );

    this.observability.increment('paymentsReconciliationUnsupported');
    const failRes = await this.outboxService.failClaimed(lease, new Error(reason), {
      retryable: false,
      maxAttempts: policy.maxAttempts,
      baseBackoffMs: policy.baseBackoffMs,
      maxBackoffMs: policy.maxBackoffMs,
      now,
    });
    if (!failRes.updated) {
      throw new StaleOutboxLeaseError(lease.id, lease.claimVersion);
    }
  }

  private async recordUnsupportedRefundReconciliation(
    refund: Refund,
    lease: OutboxLease,
    reason: string,
    policy: ReturnType<PaymentReconciliationService['getReconciliationPolicy']>,
    now: Date,
  ): Promise<void> {
    await this.prisma.$transaction((tx) =>
      createIdempotentPaymentEventInTx(tx, {
        storeId: refund.storeId,
        paymentId: refund.paymentId,
        providerEventId: lease.id,
        eventType: 'refund.reconciliation_unsupported',
        dedupeKey: `refund_reconcile_unsupported:${refund.id}:${refund.provider}`,
        payload: {
          refundId: refund.id,
          provider: refund.provider,
          outcome: 'unsupported',
          reason,
        } as Prisma.InputJsonValue,
      }),
    );

    this.observability.increment('refundsReconciliationUnsupported');
    const failRes = await this.outboxService.failClaimed(lease, new Error(reason), {
      retryable: false,
      maxAttempts: policy.maxAttempts,
      baseBackoffMs: policy.baseBackoffMs,
      maxBackoffMs: policy.maxBackoffMs,
      now,
    });
    if (!failRes.updated) {
      throw new StaleOutboxLeaseError(lease.id, lease.claimVersion);
    }
  }

  private async recordRefundConsistencyConflict(
    refund: Refund,
    lease: OutboxLease,
    eventType: string,
    details: Record<string, unknown>,
    policy: ReturnType<PaymentReconciliationService['getReconciliationPolicy']>,
    now: Date,
  ): Promise<void> {
    await this.prisma.$transaction((tx) =>
      createIdempotentPaymentEventInTx(tx, {
        storeId: refund.storeId,
        paymentId: refund.paymentId,
        providerEventId: lease.id,
        eventType,
        dedupeKey: `${eventType}:${lease.id}:${refund.id}`,
        payload: details as Prisma.InputJsonValue,
      }),
    );

    this.observability.increment('reconciliationProviderErrors');
    this.observability.increment('refundsReconciliationFailed');
    const failRes = await this.outboxService.failClaimed(
      lease,
      new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: `Refund reconciliation conflict: ${eventType}`,
      }),
      {
        retryable: false,
        maxAttempts: policy.maxAttempts,
        baseBackoffMs: policy.baseBackoffMs,
        maxBackoffMs: policy.maxBackoffMs,
        now,
      },
    );
    if (!failRes.updated) {
      throw new StaleOutboxLeaseError(lease.id, lease.claimVersion);
    }
  }
}
