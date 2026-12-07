import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { describe, expect, it } from 'vitest';
import { validateEnv } from '../src/config/env.validation';
import { PrismaService } from '../src/database/prisma.service';
import { OutboxService } from '../src/modules/outbox/outbox.service';
import {
  computeExponentialBackoffMs,
  sanitizeOutboxError,
  StaleOutboxLeaseError,
} from '../src/modules/outbox/outbox.types';

interface StoredOutboxRow {
  id: string;
  storeId: string | null;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Prisma.JsonValue;
  attempts: number;
  lastError: string | null;
  claimedBy: string | null;
  claimToken: string | null;
  claimVersion: bigint;
  claimExpiresAt: Date | null;
  nextAttemptAt: Date | null;
  deadLetteredAt: Date | null;
  processedAt: Date | null;
  createdAt: Date;
}

function createInMemoryOutboxPrisma() {
  const rows = new Map<string, StoredOutboxRow>();

  const matchesWhere = (row: StoredOutboxRow, where: Record<string, unknown>): boolean => {
    for (const [key, val] of Object.entries(where)) {
      if (key === 'AND' && Array.isArray(val)) {
        if (!val.every((sub) => matchesWhere(row, sub as Record<string, unknown>))) return false;
        continue;
      }
      if (key === 'OR' && Array.isArray(val)) {
        if (!val.some((sub) => matchesWhere(row, sub as Record<string, unknown>))) return false;
        continue;
      }
      const actual = row[key as keyof StoredOutboxRow];
      if (val === null) {
        if (actual !== null) return false;
        continue;
      }
      if (val && typeof val === 'object' && !(val instanceof Date)) {
        const op = val as { not?: unknown; lte?: Date; gt?: Date };
        if ('not' in op && op.not === null && actual === null) return false;
        if (op.lte && (!(actual instanceof Date) || actual.getTime() > op.lte.getTime())) {
          return false;
        }
        if (op.gt && (!(actual instanceof Date) || actual.getTime() <= op.gt.getTime())) {
          return false;
        }
        continue;
      }
      if (actual !== val) return false;
    }
    return true;
  };

  const outboxEvent = {
    create: async ({ data }: { data: Record<string, unknown> }) => {
      if (data['aggregateType'] === 'payment' && data['eventType'] === 'payment.initiate') {
        const dup = Array.from(rows.values()).find(
          (r) =>
            r.aggregateType === 'payment' &&
            r.aggregateId === data['aggregateId'] &&
            r.eventType === 'payment.initiate' &&
            r.processedAt === null &&
            r.deadLetteredAt === null,
        );
        if (dup) {
          const err = new Error('Unique outbox_events_active_payment_initiate_uidx') as Error & {
            code: string;
          };
          err.code = 'P2002';
          throw err;
        }
      }

      const row: StoredOutboxRow = {
        id: randomUUID(),
        storeId: (data['storeId'] as string | null) ?? null,
        aggregateType: String(data['aggregateType']),
        aggregateId: String(data['aggregateId']),
        eventType: String(data['eventType']),
        payload: (data['payload'] ?? {}) as Prisma.JsonValue,
        attempts: 0,
        lastError: null,
        claimedBy: null,
        claimToken: null,
        claimVersion: 0n,
        claimExpiresAt: null,
        nextAttemptAt: (data['nextAttemptAt'] as Date | null) ?? null,
        deadLetteredAt: null,
        processedAt: null,
        createdAt: new Date(),
      };
      rows.set(row.id, row);
      return row;
    },
    findUnique: async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null,
    findFirst: async ({ where }: { where: Record<string, unknown> }) =>
      Array.from(rows.values()).find((r) => matchesWhere(r, where)) ?? null,
    findMany: async ({ where = {}, take }: { where?: Record<string, unknown>; take?: number }) => {
      const matched = Array.from(rows.values()).filter((r) => matchesWhere(r, where));
      return typeof take === 'number' ? matched.slice(0, take) : matched;
    },
    count: async ({ where = {} }: { where?: Record<string, unknown> }) =>
      Array.from(rows.values()).filter((r) => matchesWhere(r, where)).length,
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const cur = rows.get(where.id)!;
      const next = { ...cur, ...data };
      rows.set(where.id, next);
      return next;
    },
    updateMany: async ({
      where,
      data,
    }: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }) => {
      let count = 0;
      for (const [id, r] of rows.entries()) {
        if (matchesWhere(r, where)) {
          rows.set(id, { ...r, ...data });
          count += 1;
        }
      }
      return { count };
    },
  };

  const prisma = {
    isConfigured: () => true,
    outboxEvent,
    $transaction: async <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> =>
      fn({ outboxEvent } as unknown as Prisma.TransactionClient),
  };

  return { prisma: prisma as unknown as PrismaService, rows };
}

describe('OutboxService: Fencing, Leases, Exponential Backoff & DLQ', () => {
  it('coalesces duplicate active payment.initiate enqueues idempotently inside tx', async () => {
    const { prisma } = createInMemoryOutboxPrisma();
    const outbox = new OutboxService(prisma);
    const paymentId = randomUUID();

    const first = await prisma.$transaction((tx) =>
      outbox.enqueue(tx, {
        storeId: randomUUID(),
        aggregateType: 'payment',
        aggregateId: paymentId,
        eventType: 'payment.initiate',
        payload: { paymentId },
      }),
    );
    const second = await prisma.$transaction((tx) =>
      outbox.enqueue(tx, {
        storeId: randomUUID(),
        aggregateType: 'payment',
        aggregateId: paymentId,
        eventType: 'payment.initiate',
        payload: { paymentId },
      }),
    );

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.id).toBe(first.id);
  });

  it('prevents stale worker from completing an event after lease expiry and takeover', async () => {
    const { prisma, rows } = createInMemoryOutboxPrisma();
    const outbox = new OutboxService(prisma);
    const aggId = randomUUID();

    const enqueued = await prisma.$transaction((tx) =>
      outbox.enqueue(tx, {
        aggregateType: 'refund',
        aggregateId: aggId,
        eventType: 'demo.refund.complete',
        payload: { refundId: aggId },
      }),
    );

    const t0 = new Date('2026-12-07T10:00:00.000Z');
    const claimA = await outbox.claimEventById({
      eventId: enqueued.id,
      workerId: 'worker-a',
      leaseDurationMs: 5_000,
      now: t0,
    });
    expect(claimA.claimed).toBe(true);
    if (!claimA.claimed) return;
    expect(claimA.lease.claimVersion).toBe(1n);

    // Concurrent worker B cannot steal while lease is active
    const mid = await outbox.claimEventById({
      eventId: enqueued.id,
      workerId: 'worker-b',
      leaseDurationMs: 5_000,
      now: new Date(t0.getTime() + 2_000),
    });
    expect(mid.claimed).toBe(false);
    if (!mid.claimed) {
      expect(mid.reason).toBe('locked');
    }

    // After lease expires, worker B acquires version 2 lease
    const tExpired = new Date(t0.getTime() + 6_000);
    const claimB = await outbox.claimEventById({
      eventId: enqueued.id,
      workerId: 'worker-b',
      leaseDurationMs: 5_000,
      now: tExpired,
    });
    expect(claimB.claimed).toBe(true);
    if (!claimB.claimed) return;
    expect(claimB.lease.claimVersion).toBe(2n);
    expect(claimB.lease.claimToken).not.toBe(claimA.lease.claimToken);

    // Worker A heartbeat & completion MUST fail with StaleOutboxLeaseError
    const renewedA = await outbox.heartbeatLease(claimA.lease, 5_000, tExpired);
    expect(renewedA).toBe(false);

    await expect(
      prisma.$transaction((tx) => outbox.completeClaimed(tx, claimA.lease, tExpired)),
    ).rejects.toBeInstanceOf(StaleOutboxLeaseError);

    // Worker B completes cleanly
    await prisma.$transaction((tx) => outbox.completeClaimed(tx, claimB.lease, tExpired));
    expect(rows.get(enqueued.id)?.processedAt).toEqual(tExpired);
    expect(rows.get(enqueued.id)?.claimToken).toBeNull();
  });

  it('schedules exponential backoff retries and moves event to DLQ after maxAttempts', async () => {
    const { prisma, rows } = createInMemoryOutboxPrisma();
    const env = validateEnv({
      OUTBOX_MAX_ATTEMPTS: '3',
      OUTBOX_BACKOFF_BASE_MS: '1000',
      OUTBOX_BACKOFF_MAX_MS: '10000',
    });
    const configStub = {
      get: <K extends keyof typeof env>(key: K) => env[key],
    } as never;
    const outbox = new OutboxService(prisma, configStub);

    const enqueued = await prisma.$transaction((tx) =>
      outbox.enqueue(tx, {
        aggregateType: 'refund',
        aggregateId: randomUUID(),
        eventType: 'payment.refund.process',
        payload: { ok: true },
      }),
    );

    const t0 = new Date('2026-12-07T10:00:00.000Z');
    const c1 = await outbox.claimEventById({ eventId: enqueued.id, workerId: 'w1', now: t0 });
    expect(c1.claimed).toBe(true);
    if (!c1.claimed) return;

    const f1 = await outbox.failClaimed(c1.lease, new Error('Bearer secret_tok_123 failed'), {
      now: t0,
      jitterRatio: 0,
    });
    expect(f1.deadLettered).toBe(false);
    expect(f1.attempts).toBe(1);
    expect(f1.sanitizedError).not.toContain('secret_tok_123');
    expect(f1.nextAttemptAt?.getTime()).toBe(t0.getTime() + 1_000);

    // Before backoff elapses -> not_due
    const early = await outbox.claimEventById({
      eventId: enqueued.id,
      workerId: 'w1',
      now: new Date(t0.getTime() + 500),
    });
    expect(early.claimed).toBe(false);
    if (!early.claimed) {
      expect(early.reason).toBe('not_due');
    }

    // Attempt 2 -> backoff 2000ms
    const t1 = new Date(t0.getTime() + 1_100);
    const c2 = await outbox.claimEventById({ eventId: enqueued.id, workerId: 'w1', now: t1 });
    expect(c2.claimed).toBe(true);
    if (!c2.claimed) return;
    const f2 = await outbox.failClaimed(c2.lease, 'Transient timeout', { now: t1, jitterRatio: 0 });
    expect(f2.deadLettered).toBe(false);
    expect(f2.attempts).toBe(2);
    expect(f2.nextAttemptAt?.getTime()).toBe(t1.getTime() + 2_000);

    // Attempt 3 -> hits maxAttempts=3 -> DLQ
    const t2 = new Date(t1.getTime() + 2_100);
    const c3 = await outbox.claimEventById({ eventId: enqueued.id, workerId: 'w1', now: t2 });
    expect(c3.claimed).toBe(true);
    if (!c3.claimed) return;
    const f3 = await outbox.failClaimed(c3.lease, 'Permanent outage', { now: t2, jitterRatio: 0 });
    expect(f3.deadLettered).toBe(true);
    expect(f3.attempts).toBe(3);
    expect(rows.get(enqueued.id)?.deadLetteredAt).toEqual(t2);

    const healthDlq = await outbox.getHealthSnapshot(t2);
    expect(healthDlq.deadLetteredCount).toBe(1);

    // Requeue restores eligibility
    await outbox.requeueDeadLetter(enqueued.id, t2);
    expect(rows.get(enqueued.id)?.deadLetteredAt).toBeNull();
  });

  it('caps exponential backoff and redacts secret substrings safely', () => {
    expect(
      computeExponentialBackoffMs({
        attemptNumber: 10,
        baseMs: 1000,
        maxMs: 30_000,
        jitterRatio: 0,
      }),
    ).toBe(30_000);
    expect(sanitizeOutboxError('Authorization: Bearer super_secret_jwt_abc signature="xyz"')).toBe(
      'Authorization: Bearer [REDACTED] [REDACTED]',
    );
  });
});
