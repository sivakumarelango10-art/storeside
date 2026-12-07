import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';

export interface OutboxLease {
  readonly id: string;
  readonly storeId: string | null;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly eventType: string;
  readonly payload: Prisma.JsonValue;
  readonly attempts: number;
  readonly claimedBy: string;
  readonly claimToken: string;
  readonly claimVersion: bigint;
  readonly claimExpiresAt: Date;
  readonly nextAttemptAt: Date | null;
  readonly createdAt: Date;
}

export interface EnqueueOutboxEventInput {
  storeId?: string | null;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Record<string, unknown>;
  nextAttemptAt?: Date | null;
}

export interface EnqueueOutboxEventResult {
  created: boolean;
  id: string;
  eventType: string;
}

export type ClaimByIdResult =
  | { claimed: true; lease: OutboxLease }
  | {
      claimed: false;
      reason: 'not_found' | 'already_processed' | 'dead_lettered' | 'not_due' | 'locked';
      nextAttemptAt?: Date | null;
    };

export interface OutboxFailureResult {
  updated: boolean;
  deadLettered: boolean;
  attempts: number;
  nextAttemptAt: Date | null;
  sanitizedError: string;
}

export interface OutboxHealthSnapshot {
  pendingReadyCount: number;
  activeLeaseCount: number;
  expiredLeaseCount: number;
  retryScheduledCount: number;
  deadLetteredCount: number;
}

export class StaleOutboxLeaseError extends ConflictException {
  constructor(eventId: string, expectedVersion: bigint) {
    super({
      code: ERROR_CODES.STALE_OUTBOX_LEASE,
      message: `Outbox lease for event ${eventId} (version ${expectedVersion.toString()}) is stale or superseded`,
    });
  }
}

export function computeExponentialBackoffMs(params: {
  attemptNumber: number;
  baseMs: number;
  maxMs: number;
  jitterRatio?: number;
  randomValue?: number;
}): number {
  const safeAttempt = Math.max(1, Math.floor(params.attemptNumber));
  const raw = Math.min(params.maxMs, params.baseMs * Math.pow(2, safeAttempt - 1));
  const jitterRatio = params.jitterRatio ?? 0.1;
  if (jitterRatio <= 0) {
    return Math.round(raw);
  }
  const rng = params.randomValue ?? Math.random();
  const offset = (rng * 2 - 1) * jitterRatio * raw;
  return Math.max(params.baseMs, Math.min(params.maxMs, Math.round(raw + offset)));
}

export function sanitizeOutboxError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? 'Unknown outbox error');
  return raw
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(
      /"?(?:secret|signature|token|password|apiKey|private_key)"?\s*[:=]\s*"?[^\s",}]+"?/gi,
      '[REDACTED]',
    )
    .slice(0, 500);
}
