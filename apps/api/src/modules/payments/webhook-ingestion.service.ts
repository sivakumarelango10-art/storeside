import { ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Payment, PaymentStatus, Prisma, Refund, RefundStatus, WebhookEvent } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { ValidatedEnv } from '../../config/env.validation';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { OutboxService } from '../outbox/outbox.service';
import { OutboxLease, StaleOutboxLeaseError } from '../outbox/outbox.types';
import {
  amountsEqualForCurrency,
  subtractCurrencyAmounts,
  sumCurrencyAmounts,
} from './currency-money';
import { createIdempotentPaymentEventInTx } from './payment-event.helper';
import {
  VerifiedProviderWebhookEvent,
  VerifiedWebhookRefundItem,
} from './payment-gateway.interface';
import { PaymentObservabilityService } from './payment-observability.service';
import { PaymentRuntimeService } from './payment-runtime.service';
import { RefundLifecycleService } from './refund-lifecycle.service';
import { WebhookSignatureVerifierService } from './webhook-signature.verifier';

export const WEBHOOK_RECOVERY_OUTBOX_EVENT = 'webhook.recover';

export type WebhookEventStatus =
  | 'received'
  | 'processing'
  | 'processed'
  | 'unmatched_pending'
  | 'retry_scheduled'
  | 'rejected'
  | 'dead_lettered';

const ALLOWED_WEBHOOK_TRANSITIONS: Record<WebhookEventStatus, ReadonlySet<WebhookEventStatus>> = {
  received: new Set(['processing']),
  processing: new Set([
    'processed',
    'unmatched_pending',
    'retry_scheduled',
    'rejected',
    'dead_lettered',
  ]),
  unmatched_pending: new Set([
    'processing',
    'retry_scheduled',
    'processed',
    'rejected',
    'dead_lettered',
  ]),
  retry_scheduled: new Set(['processing', 'processed', 'rejected', 'dead_lettered']),
  dead_lettered: new Set(['retry_scheduled']),
  processed: new Set(),
  rejected: new Set(),
};

export interface IngestWebhookInput {
  provider: string;
  rawBody: Buffer;
  headers: Record<string, string | string[] | undefined>;
  now?: Date;
}

export interface IngestWebhookResult {
  accepted: boolean;
  duplicate: boolean;
  provider: string;
  eventId: string;
  eventType: string;
  outcome:
    | 'captured'
    | 'authorized'
    | 'failed'
    | 'cancelled'
    | 'refund_pending'
    | 'refund_succeeded'
    | 'refund_failed'
    | 'refund_cancelled'
    | 'duplicate_ignored'
    | 'out_of_order_ignored'
    | 'unmatched_entity_pending'
    | 'unsupported_event_recorded';
  webhookEventId?: string;
  webhookStatus?: WebhookEventStatus;
  processingOutcome?: string;
  paymentId?: string;
  refundId?: string;
}

export interface ProcessWebhookRecoverySummary {
  claimed: number;
  recovered: number;
  rejected: number;
  retried: number;
  deadLettered: number;
  fencingConflicts: number;
}

export interface ReplayDeadLetterWebhookResult {
  replayed: boolean;
  webhookEventId: string;
  webhookStatus: WebhookEventStatus;
  processingOutcome: string | null;
  paymentId?: string;
  refundId?: string;
  outboxEventId: string;
}

export interface WebhookIssueSummary {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  status: string;
  processingOutcome: string | null;
  attempts: number;
  lastError: string | null;
  failureReason: string | null;
  providerPaymentId: string | null;
  matchedPaymentId: string | null;
  matchedRefundId: string | null;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  rejectedAt: string | null;
  deadLetteredAt: string | null;
  createdAt: string;
}

type TxPayloadOutcome =
  | {
      kind: 'processed';
      outcome:
        | 'captured'
        | 'authorized'
        | 'failed'
        | 'cancelled'
        | 'refund_pending'
        | 'refund_succeeded'
        | 'refund_failed'
        | 'refund_cancelled'
        | 'out_of_order_ignored'
        | 'unsupported_event_recorded';
      paymentId?: string;
      refundId?: string;
    }
  | {
      kind: 'unmatched';
      reason: string;
      paymentId?: string;
    }
  | {
      kind: 'rejected';
      conflictCode: string;
      message: string;
      outcomeReason: string;
      paymentId?: string;
      refundId?: string;
    };

function isUniqueError(error: unknown): boolean {
  return Boolean(
    error && typeof error === 'object' && (error as { code?: unknown }).code === 'P2002',
  );
}

function normalizeWebhookStatus(record: {
  status?: string | null;
  processedAt?: Date | null;
  rejectedAt?: Date | null;
  deadLetteredAt?: Date | null;
}): WebhookEventStatus {
  const s = record.status as WebhookEventStatus | undefined;
  if (
    s === 'received' ||
    s === 'processing' ||
    s === 'processed' ||
    s === 'unmatched_pending' ||
    s === 'retry_scheduled' ||
    s === 'rejected' ||
    s === 'dead_lettered'
  ) {
    return s;
  }
  if (record.processedAt) return 'processed';
  if (record.rejectedAt) return 'rejected';
  if (record.deadLetteredAt) return 'dead_lettered';
  return 'received';
}

function assertWebhookTransitionAllowed(from: WebhookEventStatus, to: WebhookEventStatus): void {
  if (from === to) {
    return;
  }
  const allowed = ALLOWED_WEBHOOK_TRANSITIONS[from];
  if (!allowed.has(to)) {
    throw new ConflictException({
      code: ERROR_CODES.INVALID_PAYMENT_STATE,
      message: `Invalid webhook status transition from "${from}" to "${to}"`,
    });
  }
}

/**
 * Verifies provider webhook signatures, enforces database-level idempotency and state machine
 * transitions in `webhook_events`, prevents duplicate `PaymentEvent` settlement/conflict writes,
 * durably schedules unmatched events for outbox recovery, and supports admin dead-letter replay.
 */
@Injectable()
export class WebhookIngestionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly signatureVerifier: WebhookSignatureVerifierService,
    private readonly paymentRuntime: PaymentRuntimeService,
    private readonly refundLifecycle: RefundLifecycleService,
    @Optional()
    private readonly observability?: PaymentObservabilityService,
    @Optional()
    private readonly outboxService?: OutboxService,
    @Optional()
    private readonly configService?: ConfigService<ValidatedEnv, true>,
    @Optional()
    private readonly auditService?: AuditService,
  ) {}

  getRecoveryPolicy(): { maxAttempts: number; baseBackoffMs: number; maxBackoffMs: number } {
    const defaultMaxAttempts = this.outboxService?.getDefaultMaxAttempts() ?? 5;
    const defaultBackoff = this.outboxService?.getDefaultBackoffConfig() ?? {
      baseMs: 5_000,
      maxMs: 300_000,
    };

    return {
      maxAttempts:
        this.configService?.get('WEBHOOK_RECOVERY_MAX_ATTEMPTS', { infer: true }) ??
        defaultMaxAttempts,
      baseBackoffMs:
        this.configService?.get('WEBHOOK_RECOVERY_BACKOFF_BASE_MS', { infer: true }) ??
        defaultBackoff.baseMs,
      maxBackoffMs:
        this.configService?.get('WEBHOOK_RECOVERY_BACKOFF_MAX_MS', { infer: true }) ??
        defaultBackoff.maxMs,
    };
  }

  async ingestWebhook(input: IngestWebhookInput): Promise<IngestWebhookResult> {
    const now = input.now ?? new Date();

    let verified: VerifiedProviderWebhookEvent;
    try {
      verified = this.signatureVerifier.verify(input.provider, {
        rawBody: input.rawBody,
        headers: input.headers,
        now,
      });
    } catch (error: unknown) {
      this.observability?.increment('webhooksRejectedSignature');
      this.observability?.logEvent('warn', 'webhook.signature_rejected', {
        provider: input.provider,
        reason: error instanceof Error ? error.message : 'Invalid signature',
      });
      throw error;
    }

    const txOutcome = await this.prisma.$transaction(async (tx) => {
      const existing = await this.acquireWebhookEventRowInTx(tx, verified, now);

      if (existing.rawBodySha256 && existing.rawBodySha256 !== verified.rawBodySha256) {
        this.observability?.increment('webhooksRejectedConsistency');
        return {
          rejectionError: new ConflictException({
            code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
            message: `Webhook event ${verified.eventId} replayed with a different payload digest`,
          }),
        };
      }

      const currentStatus = normalizeWebhookStatus(existing);

      if (currentStatus === 'processed') {
        this.observability?.increment('webhooksDuplicated');
        return {
          result: {
            accepted: true,
            duplicate: true,
            provider: verified.provider,
            eventId: verified.eventId,
            eventType: verified.eventType,
            outcome: 'duplicate_ignored' as const,
            webhookEventId: existing.id,
            webhookStatus: 'processed' as const,
            processingOutcome: existing.processingOutcome ?? undefined,
            paymentId: existing.matchedPaymentId ?? undefined,
            refundId: existing.matchedRefundId ?? undefined,
          },
        };
      }

      // Stop infinite provider retry loops for permanently rejected mismatch events while keeping rejectedAt != null, processedAt = null
      if (currentStatus === 'rejected') {
        this.observability?.increment('webhooksDuplicated');
        this.observability?.increment('webhooksRejectedDuplicate');
        return {
          result: {
            accepted: false,
            duplicate: true,
            provider: verified.provider,
            eventId: verified.eventId,
            eventType: verified.eventType,
            outcome: 'duplicate_ignored' as const,
            webhookEventId: existing.id,
            webhookStatus: 'rejected' as const,
            processingOutcome: existing.processingOutcome ?? undefined,
            paymentId: existing.matchedPaymentId ?? undefined,
            refundId: existing.matchedRefundId ?? undefined,
          },
        };
      }

      if (currentStatus === 'dead_lettered') {
        this.observability?.increment('webhooksDuplicated');
        return {
          result: {
            accepted: false,
            duplicate: true,
            provider: verified.provider,
            eventId: verified.eventId,
            eventType: verified.eventType,
            outcome: 'duplicate_ignored' as const,
            webhookEventId: existing.id,
            webhookStatus: 'dead_lettered' as const,
            processingOutcome: existing.processingOutcome ?? undefined,
          },
        };
      }

      if (currentStatus === 'processing') {
        this.observability?.increment('webhooksDuplicated');
        return {
          result: {
            accepted: true,
            duplicate: true,
            provider: verified.provider,
            eventId: verified.eventId,
            eventType: verified.eventType,
            outcome: 'duplicate_ignored' as const,
            webhookEventId: existing.id,
            webhookStatus: 'processing' as const,
          },
        };
      }

      const wasPreviouslyQueued =
        currentStatus === 'unmatched_pending' || currentStatus === 'retry_scheduled';

      assertWebhookTransitionAllowed(currentStatus, 'processing');
      const claimedProcessing = await this.casTransitionWebhookStatusInTx(
        tx,
        existing.id,
        currentStatus,
        {
          status: 'processing',
          lastAttemptAt: now,
        },
      );
      if (!claimedProcessing) {
        this.observability?.increment('webhooksDuplicated');
        return {
          result: {
            accepted: true,
            duplicate: true,
            provider: verified.provider,
            eventId: verified.eventId,
            eventType: verified.eventType,
            outcome: 'duplicate_ignored' as const,
            webhookEventId: existing.id,
          },
        };
      }

      const payloadOutcome = await this.processVerifiedPayloadInTx(tx, existing, verified, now);

      if (payloadOutcome.kind === 'processed') {
        assertWebhookTransitionAllowed('processing', 'processed');
        await tx.webhookEvent.update({
          where: { id: existing.id },
          data: {
            status: 'processed',
            processingOutcome: payloadOutcome.outcome,
            processedAt: now,
            rejectedAt: null,
            deadLetteredAt: null,
            nextAttemptAt: null,
            lastError: null,
            failureReason: null,
            lastAttemptAt: now,
            matchedPaymentId: payloadOutcome.paymentId ?? existing.matchedPaymentId ?? null,
            matchedRefundId: payloadOutcome.refundId ?? existing.matchedRefundId ?? null,
          },
        });

        await this.completeActiveRecoveryOutboxInTx(tx, existing.id, now);
        this.observability?.increment('webhooksAccepted');
        if (wasPreviouslyQueued) {
          this.observability?.increment('webhooksRecovered');
        }

        return {
          result: {
            accepted: true,
            duplicate: wasPreviouslyQueued,
            provider: verified.provider,
            eventId: verified.eventId,
            eventType: verified.eventType,
            outcome: payloadOutcome.outcome,
            webhookEventId: existing.id,
            webhookStatus: 'processed' as const,
            processingOutcome: payloadOutcome.outcome,
            paymentId: payloadOutcome.paymentId,
            refundId: payloadOutcome.refundId,
          },
        };
      }

      if (payloadOutcome.kind === 'unmatched') {
        const nextStatus: WebhookEventStatus =
          currentStatus === 'retry_scheduled' ? 'retry_scheduled' : 'unmatched_pending';
        assertWebhookTransitionAllowed('processing', nextStatus);
        const scheduledAt = existing.nextAttemptAt ?? now;

        await tx.webhookEvent.update({
          where: { id: existing.id },
          data: {
            status: nextStatus,
            processingOutcome: 'unmatched_entity_pending',
            lastError: payloadOutcome.reason,
            failureReason: payloadOutcome.reason,
            lastAttemptAt: now,
            nextAttemptAt: scheduledAt,
            matchedPaymentId: payloadOutcome.paymentId ?? existing.matchedPaymentId ?? null,
            processedAt: null,
            rejectedAt: null,
            deadLetteredAt: null,
          },
        });

        if (this.outboxService) {
          await this.outboxService.enqueue(tx, {
            storeId: null,
            aggregateType: 'webhook_event',
            aggregateId: existing.id,
            eventType: WEBHOOK_RECOVERY_OUTBOX_EVENT,
            nextAttemptAt: scheduledAt,
            payload: {
              webhookEventId: existing.id,
              provider: verified.provider,
              eventId: verified.eventId,
              eventType: verified.eventType,
            },
          });
        }

        if (wasPreviouslyQueued) {
          this.observability?.increment('webhooksDuplicated');
        } else {
          this.observability?.increment('webhooksUnmatchedQueued');
        }

        return {
          result: {
            accepted: true,
            duplicate: wasPreviouslyQueued,
            provider: verified.provider,
            eventId: verified.eventId,
            eventType: verified.eventType,
            outcome: 'unmatched_entity_pending' as const,
            webhookEventId: existing.id,
            webhookStatus: nextStatus,
            processingOutcome: 'unmatched_entity_pending',
          },
        };
      }

      // Permanent consistency / mismatch rejection -> commit explicit rejected state + conflict event
      assertWebhookTransitionAllowed('processing', 'rejected');
      await tx.webhookEvent.update({
        where: { id: existing.id },
        data: {
          status: 'rejected',
          processingOutcome: payloadOutcome.outcomeReason,
          failureReason: payloadOutcome.message.slice(0, 300),
          lastError: payloadOutcome.message.slice(0, 500),
          lastAttemptAt: now,
          nextAttemptAt: null,
          rejectedAt: now,
          processedAt: null,
          deadLetteredAt: null,
          matchedPaymentId: payloadOutcome.paymentId ?? existing.matchedPaymentId ?? null,
          matchedRefundId: payloadOutcome.refundId ?? existing.matchedRefundId ?? null,
        },
      });
      await this.completeActiveRecoveryOutboxInTx(tx, existing.id, now);

      return {
        rejectionError: new ConflictException({
          code: payloadOutcome.conflictCode,
          message: payloadOutcome.message,
        }),
      };
    });

    if ('rejectionError' in txOutcome && txOutcome.rejectionError) {
      throw txOutcome.rejectionError;
    }

    return txOutcome.result!;
  }

  /**
   * Claims eligible unmatched/retry-scheduled webhook recovery outbox jobs via PostgreSQL
   * `FOR UPDATE SKIP LOCKED` + fenced leases and re-attempts matching against appeared entities.
   */
  async processPendingWebhookRecoveries(params?: {
    workerId?: string;
    limit?: number;
    leaseDurationMs?: number;
    now?: Date;
  }): Promise<ProcessWebhookRecoverySummary> {
    if (!this.outboxService || !this.prisma.isConfigured()) {
      return {
        claimed: 0,
        recovered: 0,
        rejected: 0,
        retried: 0,
        deadLettered: 0,
        fencingConflicts: 0,
      };
    }

    const now = params?.now ?? new Date();
    const leases = await this.outboxService.claimPendingBatch({
      workerId: params?.workerId ?? `webhook-recovery-worker:${process.pid}`,
      aggregateType: 'webhook_event',
      eventType: WEBHOOK_RECOVERY_OUTBOX_EVENT,
      limit: params?.limit ?? 25,
      leaseDurationMs: params?.leaseDurationMs,
      now,
    });

    let recovered = 0;
    let rejected = 0;
    let retried = 0;
    let deadLettered = 0;
    let fencingConflicts = 0;

    for (const lease of leases) {
      this.observability?.increment('outboxClaimed');
      try {
        const res = await this.executeRecoveryLease(lease, now);
        if (res.kind === 'recovered') {
          recovered += 1;
          this.observability?.increment('outboxCompleted');
        } else if (res.kind === 'rejected') {
          rejected += 1;
          this.observability?.increment('outboxCompleted');
        } else if (res.kind === 'retried') {
          retried += 1;
          this.observability?.increment('outboxRetried');
        } else if (res.kind === 'dead_lettered') {
          deadLettered += 1;
          this.observability?.increment('outboxDeadLettered');
        }
      } catch (error: unknown) {
        if (error instanceof StaleOutboxLeaseError) {
          fencingConflicts += 1;
          this.observability?.increment('outboxFencingConflicts');
          continue;
        }
        throw error;
      }
    }

    return {
      claimed: leases.length,
      recovered,
      rejected,
      retried,
      deadLettered,
      fencingConflicts,
    };
  }

  /**
   * Lists unmatched, retry-scheduled, rejected, and dead-lettered webhook events with redacted
   * diagnostic summaries for administrative visibility.
   */
  async listWebhookIssues(params?: {
    status?: WebhookEventStatus | 'all_issues';
    limit?: number;
  }): Promise<WebhookIssueSummary[]> {
    if (!this.prisma.isConfigured()) {
      return [];
    }

    const limit = Math.max(1, Math.min(100, params?.limit ?? 25));
    const statusFilter =
      params?.status && params.status !== 'all_issues'
        ? params.status
        : { in: ['unmatched_pending', 'retry_scheduled', 'rejected', 'dead_lettered'] };

    const rows = await this.prisma.webhookEvent.findMany({
      where: { status: statusFilter },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return rows.map((row) => ({
      id: row.id,
      provider: row.provider,
      eventId: row.eventId,
      eventType: row.eventType,
      status: normalizeWebhookStatus(row),
      processingOutcome: row.processingOutcome ?? null,
      attempts: row.attempts ?? 0,
      lastError: row.lastError ?? null,
      failureReason: row.failureReason ?? null,
      providerPaymentId: row.providerPaymentId ?? null,
      matchedPaymentId: row.matchedPaymentId ?? null,
      matchedRefundId: row.matchedRefundId ?? null,
      lastAttemptAt: row.lastAttemptAt?.toISOString() ?? null,
      nextAttemptAt: row.nextAttemptAt?.toISOString() ?? null,
      rejectedAt: row.rejectedAt?.toISOString() ?? null,
      deadLetteredAt: row.deadLetteredAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /**
   * Safely replays a dead-lettered (or stuck unmatched) verified webhook event for an admin
   * without ever bypassing signature verification.
   */
  async replayDeadLetterWebhook(
    webhookEventId: string,
    actorId?: string | null,
    nowOverride?: Date,
  ): Promise<ReplayDeadLetterWebhookResult> {
    if (!this.outboxService) {
      throw new ConflictException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'OutboxService is required to replay webhook recovery events',
      });
    }

    const now = nowOverride ?? new Date();
    const record = await this.prisma.webhookEvent.findUnique({
      where: { id: webhookEventId },
    });
    if (!record) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Webhook event not found',
      });
    }

    // Security invariant: never replay an unverified or digest-less webhook record
    this.signatureVerifier.reconstructFromVerifiedRecord(record, now);

    const currentStatus = normalizeWebhookStatus(record);
    if (currentStatus === 'processed' || record.processedAt !== null) {
      throw new ConflictException({
        code: ERROR_CODES.INVALID_PAYMENT_STATE,
        message: 'Webhook event is already processed',
      });
    }
    if (currentStatus === 'rejected' || record.rejectedAt !== null) {
      throw new ConflictException({
        code: ERROR_CODES.INVALID_PAYMENT_STATE,
        message: `Webhook event was permanently rejected (${record.processingOutcome ?? 'mismatch'})`,
      });
    }

    const outboxEventId = await this.prisma.$transaction(async (tx) => {
      assertWebhookTransitionAllowed(currentStatus, 'retry_scheduled');
      await tx.webhookEvent.update({
        where: { id: record.id },
        data: {
          status: 'retry_scheduled',
          deadLetteredAt: null,
          nextAttemptAt: now,
          lastError: null,
          failureReason: null,
        },
      });

      const existingOutbox = await tx.outboxEvent.findFirst({
        where: {
          aggregateType: 'webhook_event',
          aggregateId: record.id,
          eventType: WEBHOOK_RECOVERY_OUTBOX_EVENT,
          processedAt: null,
        },
      });

      let targetOutboxId: string;
      if (existingOutbox) {
        await tx.outboxEvent.update({
          where: { id: existingOutbox.id },
          data: {
            deadLetteredAt: null,
            attempts: 0,
            claimToken: null,
            claimExpiresAt: null,
            nextAttemptAt: now,
            lastError: null,
          },
        });
        targetOutboxId = existingOutbox.id;
      } else {
        const queued = await this.outboxService!.enqueue(tx, {
          storeId: null,
          aggregateType: 'webhook_event',
          aggregateId: record.id,
          eventType: WEBHOOK_RECOVERY_OUTBOX_EVENT,
          nextAttemptAt: now,
          payload: {
            webhookEventId: record.id,
            provider: record.provider,
            eventId: record.eventId,
            eventType: record.eventType,
            replayedBy: actorId ?? null,
          },
        });
        targetOutboxId = queued.id;
      }

      if (this.auditService) {
        await this.auditService.record(
          {
            storeId: null,
            actorId: actorId ?? null,
            action: 'webhook.dead_letter_replayed',
            resourceType: 'webhook_event',
            resourceId: record.id,
            beforeData: {
              status: currentStatus,
              attempts: record.attempts,
              deadLetteredAt: record.deadLetteredAt?.toISOString() ?? null,
            },
            afterData: {
              status: 'retry_scheduled',
              outboxEventId: targetOutboxId,
            },
          },
          tx,
        );
      }

      return targetOutboxId;
    });

    this.observability?.increment('webhooksManualReplayed');

    const claim = await this.outboxService.claimEventById({
      eventId: outboxEventId,
      workerId: `admin-webhook-replay:${actorId ?? 'system'}`,
      ignoreNextAttemptAt: true,
      now,
    });

    if (claim.claimed) {
      await this.executeRecoveryLease(claim.lease, now);
    }

    const updated = await this.prisma.webhookEvent.findUnique({
      where: { id: webhookEventId },
    });

    const finalRecord = updated ?? record;
    return {
      replayed: true,
      webhookEventId: finalRecord.id,
      webhookStatus: normalizeWebhookStatus(finalRecord),
      processingOutcome: finalRecord.processingOutcome ?? null,
      paymentId: finalRecord.matchedPaymentId ?? undefined,
      refundId: finalRecord.matchedRefundId ?? undefined,
      outboxEventId,
    };
  }

  private async executeRecoveryLease(
    lease: OutboxLease,
    now: Date,
  ): Promise<
    | { kind: 'recovered'; paymentId?: string; refundId?: string }
    | { kind: 'rejected' }
    | { kind: 'retried' }
    | { kind: 'dead_lettered' }
  > {
    if (!this.outboxService) {
      throw new ConflictException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'OutboxService is required for webhook recovery',
      });
    }

    const txRes = await this.prisma.$transaction(async (tx) => {
      await this.lockWebhookRowIfSupported(tx, lease.aggregateId);
      const record = await tx.webhookEvent.findUnique({ where: { id: lease.aggregateId } });
      if (!record) {
        await this.outboxService!.completeClaimed(tx, lease, now);
        return { kind: 'recovered' as const };
      }

      const currentStatus = normalizeWebhookStatus(record);
      if (
        currentStatus === 'processed' ||
        record.processedAt !== null ||
        currentStatus === 'rejected' ||
        record.rejectedAt !== null
      ) {
        await this.outboxService!.completeClaimed(tx, lease, now);
        return {
          kind:
            currentStatus === 'rejected' || record.rejectedAt !== null
              ? ('rejected' as const)
              : ('recovered' as const),
          paymentId: record.matchedPaymentId ?? undefined,
          refundId: record.matchedRefundId ?? undefined,
        };
      }

      let verified: VerifiedProviderWebhookEvent;
      try {
        verified = this.signatureVerifier.reconstructFromVerifiedRecord(record, now);
      } catch (verifyError: unknown) {
        const message =
          verifyError instanceof Error
            ? verifyError.message.slice(0, 300)
            : 'Webhook failed signature integrity verification';
        assertWebhookTransitionAllowed(currentStatus, 'processing');
        assertWebhookTransitionAllowed('processing', 'rejected');
        await tx.webhookEvent.update({
          where: { id: record.id },
          data: {
            status: 'rejected',
            processingOutcome: 'unverified_signature_blocked',
            failureReason: message,
            lastError: message,
            attempts: lease.attempts + 1,
            lastAttemptAt: now,
            nextAttemptAt: null,
            rejectedAt: now,
            processedAt: null,
            deadLetteredAt: null,
          },
        });
        await this.outboxService!.completeClaimed(tx, lease, now);
        this.observability?.increment('webhooksRejectedSignature');
        return { kind: 'rejected' as const };
      }

      assertWebhookTransitionAllowed(currentStatus, 'processing');
      const payloadOutcome = await this.processVerifiedPayloadInTx(tx, record, verified, now);

      if (payloadOutcome.kind === 'processed') {
        assertWebhookTransitionAllowed('processing', 'processed');
        await tx.webhookEvent.update({
          where: { id: record.id },
          data: {
            status: 'processed',
            processingOutcome: payloadOutcome.outcome,
            attempts: lease.attempts + 1,
            processedAt: now,
            rejectedAt: null,
            deadLetteredAt: null,
            nextAttemptAt: null,
            lastError: null,
            failureReason: null,
            lastAttemptAt: now,
            matchedPaymentId: payloadOutcome.paymentId ?? record.matchedPaymentId ?? null,
            matchedRefundId: payloadOutcome.refundId ?? record.matchedRefundId ?? null,
          },
        });
        await this.outboxService!.completeClaimed(tx, lease, now);
        this.observability?.increment('webhooksAccepted');
        this.observability?.increment('webhooksRecovered');
        return {
          kind: 'recovered' as const,
          paymentId: payloadOutcome.paymentId,
          refundId: payloadOutcome.refundId,
        };
      }

      if (payloadOutcome.kind === 'rejected') {
        assertWebhookTransitionAllowed('processing', 'rejected');
        await tx.webhookEvent.update({
          where: { id: record.id },
          data: {
            status: 'rejected',
            processingOutcome: payloadOutcome.outcomeReason,
            attempts: lease.attempts + 1,
            rejectedAt: now,
            processedAt: null,
            deadLetteredAt: null,
            nextAttemptAt: null,
            failureReason: payloadOutcome.message.slice(0, 300),
            lastError: payloadOutcome.message.slice(0, 500),
            lastAttemptAt: now,
            matchedPaymentId: payloadOutcome.paymentId ?? record.matchedPaymentId ?? null,
            matchedRefundId: payloadOutcome.refundId ?? record.matchedRefundId ?? null,
          },
        });
        await this.outboxService!.completeClaimed(tx, lease, now);
        return { kind: 'rejected' as const };
      }

      // Still unmatched: leave webhook outbox uncompleted so failClaimed runs backoff/DLQ atomically outside tx
      return {
        kind: 'still_unmatched' as const,
        reason: payloadOutcome.reason,
        previousStatus: currentStatus,
      };
    });

    if (txRes.kind !== 'still_unmatched') {
      return txRes;
    }

    const policy = this.getRecoveryPolicy();
    const failRes = await this.outboxService.failClaimed(lease, new Error(txRes.reason), {
      retryable: true,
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
      await this.prisma.webhookEvent.updateMany({
        where: {
          id: lease.aggregateId,
          processedAt: null,
          rejectedAt: null,
          deadLetteredAt: null,
        },
        data: {
          status: 'dead_lettered',
          processingOutcome: 'recovery_exhausted',
          attempts: failRes.attempts,
          lastAttemptAt: now,
          nextAttemptAt: null,
          deadLetteredAt: now,
          lastError: failRes.sanitizedError,
          failureReason: failRes.sanitizedError,
        },
      });
      this.observability?.increment('webhooksDeadLettered');
      return { kind: 'dead_lettered' };
    }

    await this.prisma.webhookEvent.updateMany({
      where: {
        id: lease.aggregateId,
        processedAt: null,
        rejectedAt: null,
        deadLetteredAt: null,
      },
      data: {
        status: 'retry_scheduled',
        processingOutcome: 'unmatched_entity_pending',
        attempts: failRes.attempts,
        lastAttemptAt: now,
        nextAttemptAt: failRes.nextAttemptAt,
        lastError: failRes.sanitizedError,
        failureReason: failRes.sanitizedError,
      },
    });
    this.observability?.increment('webhooksRecoveryRetried');
    return { kind: 'retried' };
  }

  private async processVerifiedPayloadInTx(
    tx: Prisma.TransactionClient,
    webhookRecord: WebhookEvent,
    verified: VerifiedProviderWebhookEvent,
    now: Date,
  ): Promise<TxPayloadOutcome> {
    if (
      verified.canonicalKind === 'refund.pending' ||
      verified.canonicalKind === 'refund.succeeded' ||
      verified.canonicalKind === 'refund.failed' ||
      verified.canonicalKind === 'refund.cancelled'
    ) {
      const isChargeRefundedSummary = verified.eventType === 'charge.refunded';
      const refundItems: VerifiedWebhookRefundItem[] =
        verified.normalizedRefunds && verified.normalizedRefunds.length > 0
          ? verified.normalizedRefunds
          : [
              {
                providerRefundId: verified.providerRefundId,
                providerIdempotencyKey: verified.providerIdempotencyKey,
                canonicalKind: verified.canonicalKind,
                verifiedAmount: verified.verifiedAmount,
                verifiedCurrency: verified.verifiedCurrency,
                failureReason: verified.failureReason,
                occurredAt: verified.occurredAt,
              },
            ];

      let matchedCount = 0;
      let unmatchedCount = 0;
      let lastMatchedPaymentId: string | undefined;
      let lastMatchedRefundId: string | undefined;
      let primaryTransition: {
        outcome: 'refund_pending' | 'refund_succeeded' | 'refund_failed' | 'refund_cancelled';
        paymentId: string;
        refundId: string;
      } | null = null;

      for (const item of refundItems) {
        const isSyntheticChargeTotalFallback =
          isChargeRefundedSummary &&
          !verified.normalizedRefunds?.length &&
          item.providerRefundId === null &&
          item.providerIdempotencyKey === null;

        const lookup = await this.findTargetRefundForWebhook(tx, {
          provider: verified.provider,
          providerPaymentId: verified.providerPaymentId,
          item,
          isSyntheticChargeTotalFallback,
        });

        if (lookup.alreadySatisfiedBySucceededTotals && lookup.paymentId) {
          matchedCount += 1;
          lastMatchedPaymentId = lookup.paymentId;
          continue;
        }

        const refund = lookup.refund;
        if (!refund) {
          unmatchedCount += 1;
          continue;
        }

        matchedCount += 1;
        lastMatchedPaymentId = refund.paymentId;
        lastMatchedRefundId = refund.id;

        if (item.verifiedCurrency && item.verifiedCurrency !== refund.currency.toUpperCase()) {
          await createIdempotentPaymentEventInTx(tx, {
            storeId: refund.storeId,
            paymentId: refund.paymentId,
            providerEventId: verified.eventId,
            eventType: 'refund.webhook_currency_mismatch',
            dedupeKey: `${verified.eventId}:refund:${refund.id}:currency_mismatch`,
            payload: {
              refundId: refund.id,
              expectedCurrency: refund.currency,
              verifiedCurrency: item.verifiedCurrency,
            } as Prisma.InputJsonValue,
          });
          this.observability?.increment('webhooksRejectedConsistency');
          return {
            kind: 'rejected',
            conflictCode: ERROR_CODES.PAYMENT_CURRENCY_MISMATCH,
            message: 'Webhook refund currency does not match stored refund currency',
            outcomeReason: 'refund_currency_mismatch',
            paymentId: refund.paymentId,
            refundId: refund.id,
          };
        }

        if (
          !isSyntheticChargeTotalFallback &&
          item.verifiedAmount !== null &&
          !amountsEqualForCurrency(item.verifiedAmount, refund.amount, refund.currency)
        ) {
          await createIdempotentPaymentEventInTx(tx, {
            storeId: refund.storeId,
            paymentId: refund.paymentId,
            providerEventId: verified.eventId,
            eventType: 'refund.webhook_amount_mismatch',
            dedupeKey: `${verified.eventId}:refund:${refund.id}:amount_mismatch`,
            payload: {
              refundId: refund.id,
              expectedAmount: Number(refund.amount),
              verifiedAmount: item.verifiedAmount,
            } as Prisma.InputJsonValue,
          });
          this.observability?.increment('webhooksRejectedConsistency');
          return {
            kind: 'rejected',
            conflictCode: ERROR_CODES.PAYMENT_AMOUNT_MISMATCH,
            message: 'Webhook refund amount does not match stored refund amount',
            outcomeReason: 'refund_amount_mismatch',
            paymentId: refund.paymentId,
            refundId: refund.id,
          };
        }

        if (item.canonicalKind === 'refund.pending') {
          if (refund.status !== RefundStatus.pending) {
            await createIdempotentPaymentEventInTx(tx, {
              storeId: refund.storeId,
              paymentId: refund.paymentId,
              providerEventId: verified.eventId,
              eventType: 'refund.out_of_order_pending_ignored',
              dedupeKey: `${verified.eventId}:refund:${refund.id}:ooo_pending`,
              payload: {
                refundId: refund.id,
                currentStatus: refund.status,
              } as Prisma.InputJsonValue,
            });
            continue;
          }

          const pendingUpdated = await tx.refund.updateMany({
            where: { id: refund.id, status: RefundStatus.pending },
            data: {
              providerAttemptState: 'provider_pending',
              ...(item.providerRefundId && !refund.providerRefundId
                ? { providerRefundId: item.providerRefundId }
                : {}),
            },
          });

          if (pendingUpdated.count === 1) {
            await createIdempotentPaymentEventInTx(tx, {
              storeId: refund.storeId,
              paymentId: refund.paymentId,
              providerEventId: verified.eventId,
              eventType: `webhook.${verified.eventType}`,
              dedupeKey: `${verified.eventId}:refund:${refund.id}:pending`,
              payload: {
                refundId: refund.id,
                providerRefundId: item.providerRefundId ?? refund.providerRefundId ?? null,
                status: 'pending',
              } as Prisma.InputJsonValue,
            });
            primaryTransition = {
              outcome: 'refund_pending',
              paymentId: refund.paymentId,
              refundId: refund.id,
            };
          }
          continue;
        }

        const isCancelled = item.canonicalKind === 'refund.cancelled';
        const settled = await this.refundLifecycle.applyRefundSettlementInTx(tx, {
          refundId: refund.id,
          status: item.canonicalKind === 'refund.succeeded' ? 'succeeded' : 'failed',
          failureOutcomeState: isCancelled ? 'cancelled' : 'failed',
          providerRefundId: item.providerRefundId,
          failureReason: item.failureReason ?? (isCancelled ? 'Provider refund cancelled' : null),
          providerEventId: verified.eventId,
          eventType: `webhook.${verified.eventType}`,
          settledAt: now,
        });

        if (settled.transitioned) {
          const transitionOutcome =
            item.canonicalKind === 'refund.succeeded'
              ? 'refund_succeeded'
              : isCancelled
                ? 'refund_cancelled'
                : 'refund_failed';
          primaryTransition = {
            outcome: transitionOutcome,
            paymentId: refund.paymentId,
            refundId: refund.id,
          };
        }
      }

      if (matchedCount === 0 || (!primaryTransition && unmatchedCount > 0)) {
        return {
          kind: 'unmatched',
          reason: `Target refund not yet found for ${verified.provider} event ${verified.eventId}`,
          paymentId: lastMatchedPaymentId,
        };
      }

      return {
        kind: 'processed',
        outcome: primaryTransition ? primaryTransition.outcome : 'out_of_order_ignored',
        paymentId: primaryTransition?.paymentId ?? lastMatchedPaymentId,
        refundId: primaryTransition?.refundId ?? lastMatchedRefundId,
      };
    }

    if (verified.canonicalKind === 'unknown') {
      return {
        kind: 'processed',
        outcome: 'unsupported_event_recorded',
      };
    }

    const payment = await this.findTargetPayment(tx, verified.provider, {
      providerPaymentId: verified.providerPaymentId,
      providerIdempotencyKey: verified.providerIdempotencyKey,
    });

    if (!payment) {
      return {
        kind: 'unmatched',
        reason: `Target payment not yet found for ${verified.provider} paymentRef=${verified.providerPaymentId ?? verified.providerIdempotencyKey ?? 'none'}`,
      };
    }

    if (verified.canonicalKind === 'payment.captured') {
      if (verified.verifiedAmount === null || verified.verifiedCurrency === null) {
        await createIdempotentPaymentEventInTx(tx, {
          storeId: payment.storeId,
          paymentId: payment.id,
          providerEventId: verified.eventId,
          eventType: 'payment.webhook_missing_verified_amount',
          dedupeKey: `${verified.eventId}:missing_verified_amount`,
          payload: {
            webhookEventId: webhookRecord.id,
            providerEventId: verified.eventId,
          } as Prisma.InputJsonValue,
        });
        this.observability?.increment('webhooksRejectedConsistency');
        return {
          kind: 'rejected',
          conflictCode: ERROR_CODES.PAYMENT_AMOUNT_MISMATCH,
          message: 'Capture webhook is missing verified positive amount or ISO currency',
          outcomeReason: 'missing_verified_amount',
          paymentId: payment.id,
        };
      }

      const captureOutcome = await this.paymentRuntime.markPaymentCapturedVerifiedInTx(tx, {
        paymentId: payment.id,
        provider: verified.provider,
        providerPaymentId: verified.providerPaymentId,
        verifiedAmount: verified.verifiedAmount,
        verifiedCurrency: verified.verifiedCurrency,
        captureSource: 'webhook',
        capturedAt: verified.occurredAt,
        eventType: `webhook.${verified.eventType}`,
        providerEventId: verified.eventId,
        metadata: { webhookEventId: webhookRecord.id },
      });

      if (captureOutcome.outcome === 'conflict_quarantined') {
        const conflictReason = captureOutcome.reason ?? 'unknown_conflict';
        return {
          kind: 'rejected',
          conflictCode:
            conflictReason === 'currency_mismatch'
              ? ERROR_CODES.PAYMENT_CURRENCY_MISMATCH
              : conflictReason === 'amount_mismatch'
                ? ERROR_CODES.PAYMENT_AMOUNT_MISMATCH
                : ERROR_CODES.INVALID_PAYMENT_STATE,
          message: `Capture webhook rejected due to payment consistency conflict (${conflictReason})`,
          outcomeReason: conflictReason,
          paymentId: payment.id,
        };
      }

      return {
        kind: 'processed',
        outcome:
          captureOutcome.outcome === 'already_captured' ? 'out_of_order_ignored' : 'captured',
        paymentId: payment.id,
      };
    }

    if (verified.canonicalKind === 'payment.authorized') {
      const isTerminalOrPaid =
        payment.status === PaymentStatus.paid ||
        payment.status === PaymentStatus.partially_refunded ||
        payment.status === PaymentStatus.refunded ||
        payment.status === PaymentStatus.failed;

      if (!isTerminalOrPaid && verified.providerPaymentId && !payment.providerPaymentId) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { providerPaymentId: verified.providerPaymentId },
        });
      }

      const authEventType = isTerminalOrPaid
        ? 'payment.out_of_order_authorized_ignored'
        : `webhook.${verified.eventType}`;
      await createIdempotentPaymentEventInTx(tx, {
        storeId: payment.storeId,
        paymentId: payment.id,
        providerEventId: verified.eventId,
        eventType: authEventType,
        dedupeKey: verified.eventId,
        payload: {
          verifiedAmount: verified.verifiedAmount,
          verifiedCurrency: verified.verifiedCurrency,
        } as Prisma.InputJsonValue,
      });

      return {
        kind: 'processed',
        outcome: isTerminalOrPaid ? 'out_of_order_ignored' : 'authorized',
        paymentId: payment.id,
      };
    }

    // payment.failed or payment.cancelled
    const failTransition = await this.paymentRuntime.markPaymentFailedInTx(tx, {
      paymentId: payment.id,
      eventType: `webhook.${verified.eventType}`,
      providerEventId: verified.eventId,
      reason: verified.failureReason,
      cancelled: verified.canonicalKind === 'payment.cancelled',
    });

    return {
      kind: 'processed',
      outcome: !failTransition.transitioned
        ? 'out_of_order_ignored'
        : verified.canonicalKind === 'payment.cancelled'
          ? 'cancelled'
          : 'failed',
      paymentId: payment.id,
    };
  }

  private async acquireWebhookEventRowInTx(
    tx: Prisma.TransactionClient,
    verified: VerifiedProviderWebhookEvent,
    now: Date,
  ): Promise<WebhookEvent> {
    const rawClient = tx as unknown as {
      $executeRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<number>;
      $queryRaw?: <T = unknown>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T>;
    };

    if (typeof rawClient.$executeRaw === 'function' && typeof rawClient.$queryRaw === 'function') {
      await rawClient.$executeRaw`
        INSERT INTO public.webhook_events (
          provider,
          event_id,
          event_type,
          status,
          payload,
          signature_verified,
          verified_at,
          verification_method,
          raw_body_sha256,
          provider_payment_id,
          provider_idempotency_key,
          verified_amount,
          verified_currency,
          processed_at
        )
        VALUES (
          ${verified.provider},
          ${verified.eventId},
          ${verified.eventType},
          'received',
          ${JSON.stringify(verified.payload)}::jsonb,
          true,
          ${now}::timestamptz,
          ${verified.verificationMethod},
          ${verified.rawBodySha256},
          ${verified.providerPaymentId},
          ${verified.providerIdempotencyKey},
          ${verified.verifiedAmount},
          ${verified.verifiedCurrency},
          NULL
        )
        ON CONFLICT (provider, event_id) DO NOTHING
      `;

      const lockedRows = await rawClient.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM public.webhook_events
        WHERE provider = ${verified.provider}
          AND event_id = ${verified.eventId}
        FOR UPDATE
      `;
      const rowId = lockedRows?.[0]?.id;
      if (rowId) {
        const found = await tx.webhookEvent.findUnique({ where: { id: rowId } });
        if (found) {
          return found;
        }
      }
    }

    try {
      return await tx.webhookEvent.create({
        data: {
          provider: verified.provider,
          eventId: verified.eventId,
          eventType: verified.eventType,
          status: 'received',
          payload: verified.payload as Prisma.InputJsonValue,
          signatureVerified: true,
          verifiedAt: now,
          verificationMethod: verified.verificationMethod,
          rawBodySha256: verified.rawBodySha256,
          providerPaymentId: verified.providerPaymentId,
          providerIdempotencyKey: verified.providerIdempotencyKey,
          verifiedAmount: verified.verifiedAmount,
          verifiedCurrency: verified.verifiedCurrency,
          processedAt: null,
        },
      });
    } catch (error: unknown) {
      if (!isUniqueError(error)) {
        throw error;
      }

      const existing = await tx.webhookEvent.findUnique({
        where: {
          provider_eventId: {
            provider: verified.provider,
            eventId: verified.eventId,
          },
        },
      });
      if (!existing) {
        throw error;
      }
      return existing;
    }
  }

  private async casTransitionWebhookStatusInTx(
    tx: Prisma.TransactionClient,
    webhookEventId: string,
    expectedStatus: WebhookEventStatus,
    data: Record<string, unknown>,
  ): Promise<boolean> {
    const client = tx.webhookEvent as unknown as {
      updateMany?: (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => Promise<{ count: number }>;
      update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<unknown>;
    };

    if (typeof client.updateMany === 'function') {
      const updated = await client.updateMany({
        where: {
          id: webhookEventId,
          status: expectedStatus,
        },
        data,
      });
      return updated.count === 1;
    }

    await client.update({
      where: { id: webhookEventId },
      data,
    });
    return true;
  }

  private async completeActiveRecoveryOutboxInTx(
    tx: Prisma.TransactionClient,
    webhookEventId: string,
    completedAt: Date,
  ): Promise<void> {
    const outboxClient = tx.outboxEvent as unknown as {
      updateMany?: (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => Promise<{ count: number }>;
    };
    if (typeof outboxClient.updateMany !== 'function') {
      return;
    }

    await outboxClient.updateMany({
      where: {
        aggregateType: 'webhook_event',
        aggregateId: webhookEventId,
        eventType: WEBHOOK_RECOVERY_OUTBOX_EVENT,
        processedAt: null,
      },
      data: {
        processedAt: completedAt,
        deadLetteredAt: null,
        claimToken: null,
        claimExpiresAt: null,
        nextAttemptAt: null,
        lastError: null,
      },
    });
  }

  private async lockWebhookRowIfSupported(
    tx: Prisma.TransactionClient,
    webhookEventId: string,
  ): Promise<void> {
    const rawClient = tx as unknown as {
      $queryRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
    };
    if (typeof rawClient.$queryRaw === 'function') {
      await rawClient.$queryRaw`SELECT id FROM public.webhook_events WHERE id = ${webhookEventId}::uuid FOR UPDATE`;
    }
  }

  private async findTargetPayment(
    tx: Prisma.TransactionClient,
    provider: string,
    keys: { providerPaymentId: string | null; providerIdempotencyKey: string | null },
  ): Promise<Payment | null> {
    if (keys.providerPaymentId) {
      const byProviderId = await tx.payment.findFirst({
        where: { provider, providerPaymentId: keys.providerPaymentId },
      });
      if (byProviderId) {
        return byProviderId;
      }
    }

    if (keys.providerIdempotencyKey) {
      const byIdem = await tx.payment.findUnique({
        where: { idempotencyKey: keys.providerIdempotencyKey },
      });
      if (byIdem && byIdem.provider.toLowerCase() === provider.toLowerCase()) {
        return byIdem;
      }
    }

    return null;
  }

  private async findTargetRefundForWebhook(
    tx: Prisma.TransactionClient,
    params: {
      provider: string;
      providerPaymentId: string | null;
      item: VerifiedWebhookRefundItem;
      isSyntheticChargeTotalFallback: boolean;
    },
  ): Promise<{
    refund: Refund | null;
    alreadySatisfiedBySucceededTotals?: boolean;
    paymentId?: string;
  }> {
    const direct = await this.findTargetRefund(tx, params.provider, {
      providerRefundId: params.item.providerRefundId,
      providerIdempotencyKey: params.item.providerIdempotencyKey,
    });
    if (direct) {
      return { refund: direct };
    }

    if (!params.providerPaymentId) {
      return { refund: null };
    }

    const payment = await this.findTargetPayment(tx, params.provider, {
      providerPaymentId: params.providerPaymentId,
      providerIdempotencyKey: null,
    });
    if (
      !payment ||
      typeof (tx.refund as unknown as { findMany?: unknown }).findMany !== 'function'
    ) {
      return { refund: null };
    }

    const paymentRefunds = await tx.refund.findMany({
      where: { paymentId: payment.id },
    });

    if (params.isSyntheticChargeTotalFallback) {
      const pendingUnassigned = paymentRefunds.filter(
        (r) => r.status === RefundStatus.pending && !r.providerRefundId,
      );
      const succeededTotal = sumCurrencyAmounts(
        paymentRefunds.filter((r) => r.status === RefundStatus.succeeded).map((r) => r.amount),
        payment.currency,
      );

      const singlePending = pendingUnassigned.length === 1 ? pendingUnassigned[0] : undefined;
      if (
        singlePending &&
        params.item.verifiedAmount !== null &&
        (!params.item.verifiedCurrency ||
          params.item.verifiedCurrency === singlePending.currency.toUpperCase())
      ) {
        const deltaMinorCheck = subtractCurrencyAmounts(
          params.item.verifiedAmount,
          succeededTotal,
          payment.currency,
        );
        if (
          amountsEqualForCurrency(deltaMinorCheck, singlePending.amount, singlePending.currency)
        ) {
          return { refund: singlePending };
        }
      }

      if (
        pendingUnassigned.length === 0 &&
        params.item.verifiedAmount !== null &&
        amountsEqualForCurrency(params.item.verifiedAmount, succeededTotal, payment.currency)
      ) {
        return {
          refund: null,
          alreadySatisfiedBySucceededTotals: true,
          paymentId: payment.id,
        };
      }

      return { refund: null };
    }

    if (params.item.providerRefundId) {
      const matchingPending = paymentRefunds.filter(
        (r) =>
          r.status === RefundStatus.pending &&
          !r.providerRefundId &&
          (!params.item.verifiedCurrency ||
            params.item.verifiedCurrency === r.currency.toUpperCase()) &&
          (params.item.verifiedAmount === null ||
            amountsEqualForCurrency(params.item.verifiedAmount, r.amount, r.currency)),
      );
      const singleMatch = matchingPending.length === 1 ? matchingPending[0] : undefined;
      if (singleMatch) {
        return { refund: singleMatch };
      }
    }

    return { refund: null };
  }

  private async findTargetRefund(
    tx: Prisma.TransactionClient,
    provider: string,
    keys: { providerRefundId: string | null; providerIdempotencyKey: string | null },
  ): Promise<Refund | null> {
    if (keys.providerRefundId) {
      const byProviderRef = await tx.refund.findFirst({
        where: { provider, providerRefundId: keys.providerRefundId },
      });
      if (byProviderRef) return byProviderRef;
    }
    if (keys.providerIdempotencyKey) {
      const byIdem = await tx.refund.findFirst({
        where: { idempotencyKey: keys.providerIdempotencyKey, provider },
      });
      if (byIdem) return byIdem;
    }
    return null;
  }
}
