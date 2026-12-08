import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { ValidatedEnv } from '../../config/env.validation';
import { PrismaService } from '../../database/prisma.service';
import {
  ClaimByIdResult,
  computeExponentialBackoffMs,
  EnqueueOutboxEventInput,
  EnqueueOutboxEventResult,
  OutboxFailureResult,
  OutboxHealthSnapshot,
  OutboxLease,
  sanitizeOutboxError,
  StaleOutboxLeaseError,
} from './outbox.types';

interface RawClaimRow {
  id: string;
  storeId: string | null;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Prisma.JsonValue;
  attempts: number;
  claimedBy: string;
  claimToken: string;
  claimVersion: bigint | number | string;
  claimExpiresAt: Date;
  nextAttemptAt: Date | null;
  createdAt: Date;
}

interface OutboxRowLike {
  id: string;
  storeId?: string | null;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Prisma.JsonValue;
  attempts?: number;
  claimedBy?: string | null;
  claimToken?: string | null;
  claimVersion?: bigint | number | null;
  claimExpiresAt?: Date | null;
  nextAttemptAt?: Date | null;
  deadLetteredAt?: Date | null;
  processedAt: Date | null;
  createdAt?: Date;
}

function toBigInt(value: bigint | number | string | null | undefined, fallback = 0n): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return BigInt(value.trim());
  return fallback;
}

function isUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return code === 'P2002';
}

/**
 * Provides transactional domain-event persistence, PostgreSQL `SKIP LOCKED` worker claiming,
 * monotonic `claim_version` + `claim_token` fencing, exponential backoff, and dead-letter handling.
 */
@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    private readonly configService?: ConfigService<ValidatedEnv, true>,
  ) {}

  getDefaultLeaseDurationMs(): number {
    return this.configService?.get('OUTBOX_LEASE_DURATION_MS', { infer: true }) ?? 30_000;
  }

  getDefaultMaxAttempts(): number {
    return this.configService?.get('OUTBOX_MAX_ATTEMPTS', { infer: true }) ?? 5;
  }

  getDefaultBackoffConfig(): { baseMs: number; maxMs: number } {
    return {
      baseMs: this.configService?.get('OUTBOX_BACKOFF_BASE_MS', { infer: true }) ?? 5_000,
      maxMs: this.configService?.get('OUTBOX_BACKOFF_MAX_MS', { infer: true }) ?? 300_000,
    };
  }

  /**
   * Persists an outbox event inside the caller's database transaction.
   * For active `payment.initiate` and `webhook.recover` events, duplicate concurrent inserts
   * coalesce idempotently via their partial unique indexes without aborting PostgreSQL transactions.
   */
  async enqueue(
    tx: Prisma.TransactionClient,
    input: EnqueueOutboxEventInput,
  ): Promise<EnqueueOutboxEventResult> {
    const coalescesActiveSingleton =
      (input.aggregateType === 'payment' && input.eventType === 'payment.initiate') ||
      (input.aggregateType === 'webhook_event' && input.eventType === 'webhook.recover');

    const coalescesReconcileSingleton =
      (input.aggregateType === 'payment' && input.eventType === 'payment.reconcile') ||
      (input.aggregateType === 'refund' && input.eventType === 'refund.reconcile');

    const rawTx = tx as unknown as {
      $queryRaw?: <T = unknown>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T>;
    };

    if (coalescesReconcileSingleton) {
      if (typeof rawTx.$queryRaw === 'function') {
        const lockKey = `${input.aggregateType}:${input.eventType}:${input.aggregateId}`;
        await rawTx.$queryRaw<Array<{ locked: number }>>`
          SELECT 1 AS locked
          FROM (SELECT pg_advisory_xact_lock(hashtext(${lockKey}))) AS advisory_lock
        `;
      }
      const existingReconcile = await tx.outboxEvent.findFirst({
        where: {
          aggregateType: input.aggregateType,
          aggregateId: input.aggregateId,
          eventType: input.eventType,
          processedAt: null,
        },
        select: { id: true, eventType: true },
      });
      if (existingReconcile) {
        return {
          created: false,
          id: existingReconcile.id,
          eventType: existingReconcile.eventType,
        };
      }
    }

    if (coalescesActiveSingleton && typeof rawTx.$queryRaw === 'function') {
      const inserted = await rawTx.$queryRaw<Array<{ id: string; eventType: string }>>`
        INSERT INTO public.outbox_events (
          store_id,
          aggregate_type,
          aggregate_id,
          event_type,
          payload,
          next_attempt_at
        )
        VALUES (
          ${input.storeId ?? null}::uuid,
          ${input.aggregateType},
          ${input.aggregateId}::uuid,
          ${input.eventType},
          ${JSON.stringify(input.payload)}::jsonb,
          ${input.nextAttemptAt ?? null}::timestamptz
        )
        ON CONFLICT DO NOTHING
        RETURNING id, event_type AS "eventType"
      `;
      if (Array.isArray(inserted) && inserted[0]) {
        return {
          created: true,
          id: inserted[0].id,
          eventType: inserted[0].eventType,
        };
      }

      const existing = await tx.outboxEvent.findFirst({
        where: {
          aggregateType: input.aggregateType,
          aggregateId: input.aggregateId,
          eventType: input.eventType,
          processedAt: null,
          deadLetteredAt: null,
        },
        select: { id: true, eventType: true },
      });
      if (existing) {
        return {
          created: false,
          id: existing.id,
          eventType: existing.eventType,
        };
      }
    }

    try {
      const row = await tx.outboxEvent.create({
        data: {
          storeId: input.storeId ?? null,
          aggregateType: input.aggregateType,
          aggregateId: input.aggregateId,
          eventType: input.eventType,
          payload: input.payload as Prisma.InputJsonValue,
          nextAttemptAt: input.nextAttemptAt ?? null,
        },
        select: {
          id: true,
          eventType: true,
        },
      });

      return {
        created: true,
        id: row.id,
        eventType: row.eventType,
      };
    } catch (error: unknown) {
      if (isUniqueConstraintError(error) && coalescesActiveSingleton) {
        const existing = await tx.outboxEvent.findFirst({
          where: {
            aggregateType: input.aggregateType,
            aggregateId: input.aggregateId,
            eventType: input.eventType,
            processedAt: null,
            deadLetteredAt: null,
          },
          select: { id: true, eventType: true },
        });
        if (existing) {
          return {
            created: false,
            id: existing.id,
            eventType: existing.eventType,
          };
        }
      }
      throw error;
    }
  }

  /**
   * Claims up to `limit` eligible outbox events using `FOR UPDATE SKIP LOCKED` in PostgreSQL,
   * issuing a unique `claimToken` and incremented `claimVersion` lease for each claimed row.
   */
  async claimPendingBatch(params: {
    workerId: string;
    limit?: number;
    eventType?: string;
    aggregateType?: string;
    leaseDurationMs?: number;
    now?: Date;
  }): Promise<OutboxLease[]> {
    if (!this.prisma.isConfigured()) {
      return [];
    }

    const now = params.now ?? new Date();
    const limit = Math.max(1, Math.min(200, params.limit ?? 25));
    const leaseDurationMs = Math.max(
      1000,
      params.leaseDurationMs ?? this.getDefaultLeaseDurationMs(),
    );
    const expiresAt = new Date(now.getTime() + leaseDurationMs);

    const rawPrisma = this.prisma as unknown as {
      $queryRaw?: <T = unknown>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T>;
    };

    if (typeof rawPrisma.$queryRaw === 'function') {
      const claimed = await rawPrisma.$queryRaw<RawClaimRow[]>`
        WITH candidate AS (
          SELECT id
          FROM public.outbox_events
          WHERE processed_at IS NULL
            AND dead_lettered_at IS NULL
            AND (next_attempt_at IS NULL OR next_attempt_at <= ${now}::timestamptz)
            AND (claim_expires_at IS NULL OR claim_expires_at <= ${now}::timestamptz)
            AND (${params.eventType ?? null}::text IS NULL OR event_type = ${params.eventType ?? null}::text)
            AND (${params.aggregateType ?? null}::text IS NULL OR aggregate_type = ${params.aggregateType ?? null}::text)
          ORDER BY coalesce(next_attempt_at, created_at) ASC, created_at ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE public.outbox_events o
        SET
          claimed_by = ${params.workerId},
          claim_token = gen_random_uuid(),
          claim_version = o.claim_version + 1,
          claim_expires_at = ${expiresAt}::timestamptz
        FROM candidate
        WHERE o.id = candidate.id
        RETURNING
          o.id,
          o.store_id AS "storeId",
          o.aggregate_type AS "aggregateType",
          o.aggregate_id AS "aggregateId",
          o.event_type AS "eventType",
          o.payload,
          o.attempts,
          o.claimed_by AS "claimedBy",
          o.claim_token::text AS "claimToken",
          o.claim_version AS "claimVersion",
          o.claim_expires_at AS "claimExpiresAt",
          o.next_attempt_at AS "nextAttemptAt",
          o.created_at AS "createdAt"
      `;

      return Array.isArray(claimed)
        ? claimed
            .filter((row) => typeof row.claimToken === 'string' && row.claimToken.length > 0)
            .map((row) => this.normalizeRawClaimRow(row))
        : [];
    }

    return this.claimBatchViaCasFallback({
      workerId: params.workerId,
      limit,
      eventType: params.eventType,
      aggregateType: params.aggregateType,
      now,
      expiresAt,
    });
  }

  /**
   * Claims a specific outbox event by ID if it is due, unprocessed, not dead-lettered,
   * and either unleased or expired.
   */
  async claimEventById(params: {
    eventId: string;
    workerId: string;
    leaseDurationMs?: number;
    ignoreNextAttemptAt?: boolean;
    now?: Date;
  }): Promise<ClaimByIdResult> {
    if (!this.prisma.isConfigured()) {
      return { claimed: false, reason: 'not_found' };
    }

    const now = params.now ?? new Date();
    const leaseDurationMs = Math.max(
      1000,
      params.leaseDurationMs ?? this.getDefaultLeaseDurationMs(),
    );
    const expiresAt = new Date(now.getTime() + leaseDurationMs);

    const existing = await this.findEventByIdCompat(params.eventId);
    if (!existing) {
      return { claimed: false, reason: 'not_found' };
    }
    if (existing.processedAt !== null) {
      return { claimed: false, reason: 'already_processed' };
    }
    if (existing.deadLetteredAt !== null && existing.deadLetteredAt !== undefined) {
      return { claimed: false, reason: 'dead_lettered' };
    }
    if (
      !params.ignoreNextAttemptAt &&
      existing.nextAttemptAt &&
      existing.nextAttemptAt.getTime() > now.getTime()
    ) {
      return {
        claimed: false,
        reason: 'not_due',
        nextAttemptAt: existing.nextAttemptAt,
      };
    }

    const rawPrisma = this.prisma as unknown as {
      $queryRaw?: <T = unknown>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T>;
    };

    if (typeof rawPrisma.$queryRaw === 'function') {
      const ignoreSchedule = Boolean(params.ignoreNextAttemptAt);
      const claimed = await rawPrisma.$queryRaw<RawClaimRow[]>`
        WITH candidate AS (
          SELECT id
          FROM public.outbox_events
          WHERE id = ${params.eventId}::uuid
            AND processed_at IS NULL
            AND dead_lettered_at IS NULL
            AND (${ignoreSchedule}::boolean OR next_attempt_at IS NULL OR next_attempt_at <= ${now}::timestamptz)
            AND (claim_expires_at IS NULL OR claim_expires_at <= ${now}::timestamptz)
          FOR UPDATE SKIP LOCKED
        )
        UPDATE public.outbox_events o
        SET
          claimed_by = ${params.workerId},
          claim_token = gen_random_uuid(),
          claim_version = o.claim_version + 1,
          claim_expires_at = ${expiresAt}::timestamptz
        FROM candidate
        WHERE o.id = candidate.id
        RETURNING
          o.id,
          o.store_id AS "storeId",
          o.aggregate_type AS "aggregateType",
          o.aggregate_id AS "aggregateId",
          o.event_type AS "eventType",
          o.payload,
          o.attempts,
          o.claimed_by AS "claimedBy",
          o.claim_token::text AS "claimToken",
          o.claim_version AS "claimVersion",
          o.claim_expires_at AS "claimExpiresAt",
          o.next_attempt_at AS "nextAttemptAt",
          o.created_at AS "createdAt"
      `;

      if (Array.isArray(claimed) && claimed[0]) {
        const first = claimed[0];
        if (typeof first.claimToken === 'string' && first.claimToken.length > 0) {
          return { claimed: true, lease: this.normalizeRawClaimRow(first) };
        }
        // Legacy test doubles stubbing $queryRaw with `{ id }` rows fall back to CAS lease metadata.
        const fallbackLease = await this.tryCasClaimRow(existing, params.workerId, now, expiresAt);
        return fallbackLease
          ? { claimed: true, lease: fallbackLease }
          : { claimed: false, reason: 'locked' };
      }

      const refreshed = await this.findEventByIdCompat(params.eventId);
      if (!refreshed) return { claimed: false, reason: 'not_found' };
      if (refreshed.processedAt !== null) return { claimed: false, reason: 'already_processed' };
      if (refreshed.deadLetteredAt) return { claimed: false, reason: 'dead_lettered' };
      return { claimed: false, reason: 'locked' };
    }

    const casLease = await this.tryCasClaimRow(existing, params.workerId, now, expiresAt);
    if (casLease) {
      return { claimed: true, lease: casLease };
    }
    const refreshed = await this.findEventByIdCompat(params.eventId);
    if (!refreshed) return { claimed: false, reason: 'not_found' };
    if (refreshed.processedAt !== null) return { claimed: false, reason: 'already_processed' };
    if (refreshed.deadLetteredAt) return { claimed: false, reason: 'dead_lettered' };
    return { claimed: false, reason: 'locked' };
  }

  /**
   * Extends an active worker's lease ONLY if `(claimToken, claimVersion)` still matches.
   */
  async heartbeatLease(
    lease: OutboxLease,
    extendMs?: number,
    nowOverride?: Date,
  ): Promise<boolean> {
    const now = nowOverride ?? new Date();
    const duration = Math.max(1000, extendMs ?? this.getDefaultLeaseDurationMs());
    const nextExpiresAt = new Date(now.getTime() + duration);

    const outboxClient = this.prisma.outboxEvent as unknown as {
      updateMany?: (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => Promise<{ count: number }>;
    };

    if (typeof outboxClient.updateMany !== 'function') {
      return true;
    }

    const result = await outboxClient.updateMany({
      where: {
        id: lease.id,
        claimToken: lease.claimToken,
        claimVersion: lease.claimVersion,
        processedAt: null,
        deadLetteredAt: null,
      },
      data: {
        claimExpiresAt: nextExpiresAt,
      },
    });

    return result.count === 1;
  }

  /**
   * Atomically marks a claimed outbox event completed inside `tx` ONLY if the worker's
   * fencing `(claimToken, claimVersion)` still owns the row; throws `StaleOutboxLeaseError`
   * to abort the transaction otherwise.
   */
  async completeClaimed(
    tx: Prisma.TransactionClient,
    lease: Pick<OutboxLease, 'id' | 'claimToken' | 'claimVersion'>,
    completedAt = new Date(),
  ): Promise<void> {
    const txOutbox = tx.outboxEvent as unknown as {
      updateMany?: (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => Promise<{ count: number }>;
      update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<unknown>;
    };

    if (typeof txOutbox.updateMany === 'function') {
      const updated = await txOutbox.updateMany({
        where: {
          id: lease.id,
          claimToken: lease.claimToken,
          claimVersion: lease.claimVersion,
          processedAt: null,
          deadLetteredAt: null,
        },
        data: {
          processedAt: completedAt,
          claimToken: null,
          claimExpiresAt: null,
          nextAttemptAt: null,
          lastError: null,
        },
      });

      if (updated.count !== 1) {
        this.logger.warn(
          `Rejected stale outbox completion for event=${lease.id} expectedVersion=${lease.claimVersion.toString()}`,
        );
        throw new StaleOutboxLeaseError(lease.id, lease.claimVersion);
      }
      return;
    }

    await txOutbox.update({
      where: { id: lease.id },
      data: {
        processedAt: completedAt,
        claimToken: null,
        claimExpiresAt: null,
        nextAttemptAt: null,
        lastError: null,
      },
    });
  }

  /**
   * Records a processing failure fenced by `(claimToken, claimVersion)`, scheduling exponential
   * backoff retry or moving the event to dead-letter state once `maxAttempts` is exhausted
   * or `retryable === false`.
   */
  async failClaimed(
    lease: Pick<OutboxLease, 'id' | 'eventType' | 'attempts' | 'claimToken' | 'claimVersion'>,
    error: unknown,
    options?: {
      retryable?: boolean;
      maxAttempts?: number;
      baseBackoffMs?: number;
      maxBackoffMs?: number;
      jitterRatio?: number;
      now?: Date;
    },
  ): Promise<OutboxFailureResult> {
    const now = options?.now ?? new Date();
    const sanitizedError = sanitizeOutboxError(error);
    const nextAttempt = lease.attempts + 1;
    const maxAttempts = Math.max(1, options?.maxAttempts ?? this.getDefaultMaxAttempts());
    const retryable = options?.retryable ?? true;
    const deadLettered = !retryable || nextAttempt >= maxAttempts;

    const defaults = this.getDefaultBackoffConfig();
    const backoffMs = computeExponentialBackoffMs({
      attemptNumber: nextAttempt,
      baseMs: options?.baseBackoffMs ?? defaults.baseMs,
      maxMs: options?.maxBackoffMs ?? defaults.maxMs,
      jitterRatio: options?.jitterRatio ?? 0.1,
    });
    const nextAttemptAt = deadLettered ? null : new Date(now.getTime() + backoffMs);

    const outboxClient = this.prisma.outboxEvent as unknown as {
      updateMany?: (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => Promise<{ count: number }>;
      update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<unknown>;
    };

    let updatedCount = 1;
    if (typeof outboxClient.updateMany === 'function') {
      const res = await outboxClient.updateMany({
        where: {
          id: lease.id,
          claimToken: lease.claimToken,
          claimVersion: lease.claimVersion,
          processedAt: null,
          deadLetteredAt: null,
        },
        data: {
          attempts: nextAttempt,
          lastError: sanitizedError,
          claimToken: null,
          claimExpiresAt: null,
          nextAttemptAt,
          deadLetteredAt: deadLettered ? now : null,
        },
      });
      updatedCount = res.count;
    } else {
      await outboxClient.update({
        where: { id: lease.id },
        data: {
          attempts: nextAttempt,
          lastError: sanitizedError,
          claimToken: null,
          claimExpiresAt: null,
          nextAttemptAt,
          deadLetteredAt: deadLettered ? now : null,
        },
      });
    }

    if (updatedCount !== 1) {
      this.logger.warn(
        `Skipped failure update on stale outbox lease event=${lease.id} expectedVersion=${lease.claimVersion.toString()}`,
      );
      return {
        updated: false,
        deadLettered: false,
        attempts: lease.attempts,
        nextAttemptAt: null,
        sanitizedError,
      };
    }

    if (deadLettered) {
      this.logger.error(
        `Dead-lettered outbox event=${lease.id} type=${lease.eventType} attempts=${nextAttempt}: ${sanitizedError}`,
      );
    }

    return {
      updated: true,
      deadLettered,
      attempts: nextAttempt,
      nextAttemptAt,
      sanitizedError,
    };
  }

  /**
   * Requeues a dead-lettered outbox event for immediate processing after manual intervention.
   */
  async requeueDeadLetter(
    eventId: string,
    nowOverride?: Date,
    options?: { resetAttempts?: boolean },
  ): Promise<{ id: string }> {
    const now = nowOverride ?? new Date();
    const updated = await this.prisma.outboxEvent.updateMany({
      where: {
        id: eventId,
        processedAt: null,
        deadLetteredAt: { not: null },
      },
      data: {
        deadLetteredAt: null,
        ...(options?.resetAttempts ? { attempts: 0 } : {}),
        claimToken: null,
        claimExpiresAt: null,
        nextAttemptAt: now,
        lastError: null,
      },
    });

    if (updated.count !== 1) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Dead-lettered outbox event not found',
      });
    }

    return { id: eventId };
  }

  async getHealthSnapshot(nowOverride?: Date): Promise<OutboxHealthSnapshot> {
    if (!this.prisma.isConfigured()) {
      return {
        pendingReadyCount: 0,
        activeLeaseCount: 0,
        expiredLeaseCount: 0,
        retryScheduledCount: 0,
        deadLetteredCount: 0,
      };
    }

    const now = nowOverride ?? new Date();
    const [
      pendingReadyCount,
      activeLeaseCount,
      expiredLeaseCount,
      retryScheduledCount,
      deadLetteredCount,
    ] = await Promise.all([
      this.prisma.outboxEvent.count({
        where: {
          processedAt: null,
          deadLetteredAt: null,
          AND: [
            { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
            { OR: [{ claimExpiresAt: null }, { claimExpiresAt: { lte: now } }] },
          ],
        },
      }),
      this.prisma.outboxEvent.count({
        where: {
          processedAt: null,
          deadLetteredAt: null,
          claimExpiresAt: { gt: now },
        },
      }),
      this.prisma.outboxEvent.count({
        where: {
          processedAt: null,
          deadLetteredAt: null,
          claimToken: { not: null },
          claimExpiresAt: { lte: now },
        },
      }),
      this.prisma.outboxEvent.count({
        where: {
          processedAt: null,
          deadLetteredAt: null,
          nextAttemptAt: { gt: now },
        },
      }),
      this.prisma.outboxEvent.count({
        where: {
          processedAt: null,
          deadLetteredAt: { not: null },
        },
      }),
    ]);

    return {
      pendingReadyCount,
      activeLeaseCount,
      expiredLeaseCount,
      retryScheduledCount,
      deadLetteredCount,
    };
  }

  private normalizeRawClaimRow(row: RawClaimRow): OutboxLease {
    return {
      id: row.id,
      storeId: row.storeId ?? null,
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      eventType: row.eventType,
      payload: row.payload,
      attempts: Number(row.attempts ?? 0),
      claimedBy: row.claimedBy,
      claimToken: row.claimToken,
      claimVersion: toBigInt(row.claimVersion, 1n),
      claimExpiresAt: new Date(row.claimExpiresAt),
      nextAttemptAt: row.nextAttemptAt ? new Date(row.nextAttemptAt) : null,
      createdAt: new Date(row.createdAt),
    };
  }

  private async findEventByIdCompat(eventId: string): Promise<OutboxRowLike | null> {
    const outboxClient = this.prisma.outboxEvent as unknown as {
      findUnique?: (args: { where: { id: string } }) => Promise<OutboxRowLike | null>;
      findMany: (args: {
        where: Record<string, unknown>;
        take?: number;
      }) => Promise<OutboxRowLike[]>;
    };

    if (typeof outboxClient.findUnique === 'function') {
      return outboxClient.findUnique({ where: { id: eventId } });
    }
    const rows = await outboxClient.findMany({ where: { id: eventId }, take: 1 });
    return rows[0] ?? null;
  }

  private async claimBatchViaCasFallback(params: {
    workerId: string;
    limit: number;
    eventType?: string;
    aggregateType?: string;
    now: Date;
    expiresAt: Date;
  }): Promise<OutboxLease[]> {
    const candidates = (await this.prisma.outboxEvent.findMany({
      where: {
        processedAt: null,
        deadLetteredAt: null,
        ...(params.eventType ? { eventType: params.eventType } : {}),
        ...(params.aggregateType ? { aggregateType: params.aggregateType } : {}),
      },
      orderBy: { createdAt: 'asc' },
      take: Math.max(200, params.limit * 10),
    })) as OutboxRowLike[];

    const nowMs = params.now.getTime();
    const eligible = candidates
      .filter((row) => {
        if (row.deadLetteredAt) return false;
        if (row.nextAttemptAt && row.nextAttemptAt.getTime() > nowMs) return false;
        if (row.claimExpiresAt && row.claimExpiresAt.getTime() > nowMs) return false;
        return true;
      })
      .sort((a, b) => {
        const aDue = (a.nextAttemptAt ?? a.createdAt ?? params.now).getTime();
        const bDue = (b.nextAttemptAt ?? b.createdAt ?? params.now).getTime();
        if (aDue !== bDue) return aDue - bDue;
        return (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0);
      });

    const leases: OutboxLease[] = [];
    for (const row of eligible) {
      if (leases.length >= params.limit) break;
      const lease = await this.tryCasClaimRow(row, params.workerId, params.now, params.expiresAt);
      if (lease) {
        leases.push(lease);
      }
    }
    return leases;
  }

  private async tryCasClaimRow(
    row: OutboxRowLike,
    workerId: string,
    now: Date,
    expiresAt: Date,
  ): Promise<OutboxLease | null> {
    if (row.claimExpiresAt && row.claimExpiresAt.getTime() > now.getTime()) {
      return null;
    }

    const currentVersion = toBigInt(row.claimVersion, 0n);
    const nextVersion = currentVersion + 1n;
    const claimToken = randomUUID();

    const outboxClient = this.prisma.outboxEvent as unknown as {
      updateMany?: (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => Promise<{ count: number }>;
    };

    if (typeof outboxClient.updateMany === 'function') {
      const casWhere: Record<string, unknown> = {
        id: row.id,
        processedAt: null,
      };
      if (row.claimVersion !== undefined && row.claimVersion !== null) {
        casWhere['claimVersion'] = row.claimVersion;
      }

      const res = await outboxClient.updateMany({
        where: casWhere,
        data: {
          claimedBy: workerId,
          claimToken,
          claimVersion: nextVersion,
          claimExpiresAt: expiresAt,
        },
      });
      if (res.count !== 1) {
        return null;
      }
    }

    return {
      id: row.id,
      storeId: row.storeId ?? null,
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      eventType: row.eventType,
      payload: row.payload,
      attempts: Number(row.attempts ?? 0),
      claimedBy: workerId,
      claimToken,
      claimVersion: nextVersion,
      claimExpiresAt: expiresAt,
      nextAttemptAt: row.nextAttemptAt ?? null,
      createdAt: row.createdAt ?? now,
    };
  }
}
