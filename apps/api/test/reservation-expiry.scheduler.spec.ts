import { ConfigService } from '@nestjs/config';
import { CheckoutSessionStatus, StockReservationStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateEnv, ValidatedEnv } from '../src/config/env.validation';
import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { ReservationExpiryScheduler } from '../src/modules/inventory/reservation-expiry.scheduler';
import { ReservationsService } from '../src/modules/inventory/reservations.service';

const STORE_A = '42000000-0000-4000-8000-000000000001';
const STORE_B = '42000000-0000-4000-8000-000000000002';

interface MockInventoryItem {
  id: string;
  storeId: string;
  variantId: string;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  trackInventory: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface MockReservationGroup {
  id: string;
  storeId: string;
  checkoutSessionId: string | null;
  idempotencyKey: string;
  requestFingerprint: string;
  referenceType: string | null;
  referenceId: string | null;
  status: StockReservationStatus;
  expiresAt: Date;
  confirmedAt: Date | null;
  releasedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MockReservationLine {
  id: string;
  storeId: string;
  groupId: string;
  inventoryItemId: string;
  checkoutSessionId: string | null;
  quantity: number;
  status: StockReservationStatus;
  expiresAt: Date;
  confirmedAt: Date | null;
  releasedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MockCheckoutSession {
  id: string;
  storeId: string;
  status: CheckoutSessionStatus;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Stateful in-memory Prisma double that simulates `FOR UPDATE SKIP LOCKED` across concurrent
 * transactions, trigger-maintained `available = on_hand - reserved`, and transactional rollback.
 * Not a substitute for live PostgreSQL MVCC testing.
 */
function createExpiryTestPrisma() {
  const inventoryItems = new Map<string, MockInventoryItem>();
  const groups = new Map<string, MockReservationGroup>();
  const lines = new Map<string, MockReservationLine>();
  const checkoutSessions = new Map<string, MockCheckoutSession>();
  const auditLogs: Array<Record<string, unknown>> = [];
  const lockedGroupIds = new Set<string>();
  const lockedCheckoutIds = new Set<string>();
  let failNextBatch = false;

  const syncItem = (row: MockInventoryItem): MockInventoryItem => {
    const available = row.onHand - row.reserved;
    if (row.onHand < 0 || row.reserved < 0 || row.reserved > row.onHand || available < 0) {
      throw new Error('CHECK constraint violation on inventory_items');
    }
    return { ...row, available };
  };

  const hydrateGroup = (group: MockReservationGroup) => ({
    ...group,
    items: Array.from(lines.values())
      .filter((l) => l.groupId === group.id)
      .sort((a, b) => a.inventoryItemId.localeCompare(b.inventoryItemId)),
  });

  const addItem = (id: string, storeId: string, onHand: number, reserved: number) => {
    const now = new Date();
    inventoryItems.set(
      id,
      syncItem({
        id,
        storeId,
        variantId: randomUUID(),
        onHand,
        reserved,
        available: onHand - reserved,
        lowStockThreshold: 5,
        trackInventory: true,
        createdAt: now,
        updatedAt: now,
      }),
    );
  };

  const addGroup = (
    id: string,
    storeId: string,
    status: StockReservationStatus,
    expiresAt: Date,
    itemId: string,
    quantity: number,
    checkoutSessionId: string | null = null,
  ) => {
    const now = new Date();
    groups.set(id, {
      id,
      storeId,
      checkoutSessionId,
      idempotencyKey: `idem-${id}`,
      requestFingerprint: `fp-${id}`,
      referenceType: null,
      referenceId: null,
      status,
      expiresAt,
      confirmedAt: status === StockReservationStatus.confirmed ? now : null,
      releasedAt: status === StockReservationStatus.released ? now : null,
      createdAt: now,
      updatedAt: now,
    });
    lines.set(randomUUID(), {
      id: randomUUID(),
      storeId,
      groupId: id,
      inventoryItemId: itemId,
      checkoutSessionId,
      quantity,
      status,
      expiresAt,
      confirmedAt: status === StockReservationStatus.confirmed ? now : null,
      releasedAt: status === StockReservationStatus.released ? now : null,
      createdAt: now,
      updatedAt: now,
    });
  };

  const addCheckoutSession = (
    id: string,
    storeId: string,
    status: CheckoutSessionStatus,
    expiresAt: Date,
  ) => {
    const now = new Date();
    checkoutSessions.set(id, {
      id,
      storeId,
      status,
      expiresAt,
      createdAt: now,
      updatedAt: now,
    });
  };

  const makeTxClient = (
    txLockedGroups: Set<string>,
    txLockedCheckouts: Set<string>,
    delayMs = 0,
  ) => ({
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join(' ');
      if (
        !sql.includes('FROM public.checkout_sessions') &&
        sql.includes('stock_reservation_groups') &&
        sql.includes('SKIP LOCKED')
      ) {
        const now = values[0] as Date;
        const limit = values[1] as number;
        const picked = Array.from(groups.values())
          .filter(
            (g) =>
              g.status === StockReservationStatus.active &&
              g.expiresAt.getTime() <= now.getTime() &&
              !lockedGroupIds.has(g.id),
          )
          .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime() || a.id.localeCompare(b.id))
          .slice(0, limit);

        for (const g of picked) {
          lockedGroupIds.add(g.id);
          txLockedGroups.add(g.id);
        }
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        return picked.map((g) => ({ id: g.id }));
      }
      if (sql.includes('public.checkout_sessions') && sql.includes('ANY(')) {
        const ids = values[0] as string[];
        const picked = Array.from(checkoutSessions.values())
          .filter((cs) => ids.includes(cs.id) && !lockedCheckoutIds.has(cs.id))
          .sort((a, b) => a.id.localeCompare(b.id));
        for (const cs of picked) {
          lockedCheckoutIds.add(cs.id);
          txLockedCheckouts.add(cs.id);
        }
        return picked.map((cs) => ({ id: cs.id }));
      }
      if (sql.includes('public.checkout_sessions') && sql.includes('SKIP LOCKED')) {
        const hasStore = sql.includes('cs.store_id =');
        const now = (hasStore ? values[1] : values[0]) as Date;
        const limit = (hasStore ? values[2] : values[1]) as number;
        const picked = Array.from(checkoutSessions.values())
          .filter(
            (cs) =>
              cs.status === CheckoutSessionStatus.open &&
              cs.expiresAt.getTime() <= now.getTime() &&
              !lockedCheckoutIds.has(cs.id) &&
              !Array.from(groups.values()).some(
                (g) => g.checkoutSessionId === cs.id && g.status === StockReservationStatus.active,
              ),
          )
          .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime() || a.id.localeCompare(b.id))
          .slice(0, limit);

        for (const cs of picked) {
          lockedCheckoutIds.add(cs.id);
          txLockedCheckouts.add(cs.id);
        }
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        return picked.map((cs) => ({ id: cs.id, store_id: cs.storeId }));
      }
      return [];
    },
    checkoutSession: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        const idIn = (where['id'] as { in?: string[] } | undefined)?.in;
        return Array.from(checkoutSessions.values()).filter((cs) => !idIn || idIn.includes(cs.id));
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id?: { in: string[] }; status?: CheckoutSessionStatus };
        data: Partial<MockCheckoutSession>;
      }) => {
        let count = 0;
        for (const [id, cs] of checkoutSessions.entries()) {
          if (where.id?.in && !where.id.in.includes(id)) continue;
          if (where.status && cs.status !== where.status) continue;
          checkoutSessions.set(id, { ...cs, ...data, updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
    },
    stockReservationGroup: {
      findMany: async ({ where, take }: { where: Record<string, unknown>; take?: number }) => {
        const idIn = (where['id'] as { in?: string[] } | undefined)?.in;
        const rows = Array.from(groups.values())
          .filter((g) => {
            if (idIn && !idIn.includes(g.id)) return false;
            if (where['status'] && g.status !== where['status']) return false;
            return true;
          })
          .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime() || a.id.localeCompare(b.id))
          .map(hydrateGroup);
        return typeof take === 'number' ? rows.slice(0, take) : rows;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: { in: string[] }; status: StockReservationStatus };
        data: Partial<MockReservationGroup>;
      }) => {
        let count = 0;
        for (const [id, g] of groups.entries()) {
          if (!where.id.in.includes(id) || g.status !== where.status) continue;
          groups.set(id, { ...g, ...data, updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
    },
    stockReservation: {
      updateMany: async ({
        where,
        data,
      }: {
        where: { groupId: { in: string[] }; status: StockReservationStatus };
        data: Partial<MockReservationLine>;
      }) => {
        let count = 0;
        for (const [id, l] of lines.entries()) {
          if (!where.groupId.in.includes(l.groupId) || l.status !== where.status) continue;
          lines.set(id, { ...l, ...data, updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
    },
    inventoryItem: {
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { reserved: { decrement: number } };
      }) => {
        if (failNextBatch) {
          failNextBatch = false;
          throw new Error('Simulated transient database error in batch');
        }
        const existing = inventoryItems.get(where.id)!;
        const next = syncItem({
          ...existing,
          reserved: existing.reserved - data.reserved.decrement,
          updatedAt: new Date(),
        });
        inventoryItems.set(where.id, next);
        return next;
      },
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        auditLogs.push({ id: randomUUID(), ...data });
        return data;
      },
    },
  });

  const makePrismaInstance = (delayMs = 0) =>
    ({
      isConfigured: () => true,
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
        const txLockedGroups = new Set<string>();
        const txLockedCheckouts = new Set<string>();
        const snapItems = new Map(
          Array.from(inventoryItems.entries()).map(([k, v]) => [k, { ...v }]),
        );
        const snapGroups = new Map(Array.from(groups.entries()).map(([k, v]) => [k, { ...v }]));
        const snapLines = new Map(Array.from(lines.entries()).map(([k, v]) => [k, { ...v }]));
        const snapCheckouts = new Map(
          Array.from(checkoutSessions.entries()).map(([k, v]) => [k, { ...v }]),
        );
        const snapAuditsLen = auditLogs.length;

        try {
          return await fn(makeTxClient(txLockedGroups, txLockedCheckouts, delayMs));
        } catch (err) {
          inventoryItems.clear();
          snapItems.forEach((v, k) => inventoryItems.set(k, v));
          groups.clear();
          snapGroups.forEach((v, k) => groups.set(k, v));
          lines.clear();
          snapLines.forEach((v, k) => lines.set(k, v));
          checkoutSessions.clear();
          snapCheckouts.forEach((v, k) => checkoutSessions.set(k, v));
          auditLogs.length = snapAuditsLen;
          throw err;
        } finally {
          txLockedGroups.forEach((id) => lockedGroupIds.delete(id));
          txLockedCheckouts.forEach((id) => lockedCheckoutIds.delete(id));
        }
      },
    }) as unknown as PrismaService;

  return {
    inventoryItems,
    groups,
    lines,
    checkoutSessions,
    auditLogs,
    addItem,
    addGroup,
    addCheckoutSession,
    makePrismaInstance,
    triggerNextBatchFailure: () => {
      failNextBatch = true;
    },
  };
}

function makeConfig(overrides: Record<string, unknown> = {}): ConfigService<ValidatedEnv, true> {
  const env = validateEnv({
    NODE_ENV: 'development',
    RESERVATION_EXPIRY_ENABLED: true,
    RESERVATION_EXPIRY_INTERVAL_MS: 5000,
    RESERVATION_EXPIRY_BATCH_SIZE: 2,
    RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN: 10,
    ...overrides,
  });
  return {
    get: <K extends keyof ValidatedEnv>(key: K) => env[key],
  } as ConfigService<ValidatedEnv, true>;
}

describe('Module 5: Automatic ReservationExpiryScheduler', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('discovers and expires overdue groups across stores in multiple batches without touching confirmed, released, or unexpired holds', async () => {
    const db = createExpiryTestPrisma();
    const itemA = '80000000-0000-4000-8000-000000000001';
    const itemB = '80000000-0000-4000-8000-000000000002';
    db.addItem(itemA, STORE_A, 30, 12); // 3 overdue*2 + 1 unexpired*3 + 1 confirmed*3 = 12
    db.addItem(itemB, STORE_B, 20, 6); // 2 overdue*2 + 1 released(0 active) + 1 unexpired*2 = 6

    const past = (sec: number) => new Date(Date.now() - sec * 1000);
    const future = new Date(Date.now() + 300_000);

    // 5 overdue active groups across Store A and Store B (batchSize=2 -> 3 batches: 2+2+1)
    db.addGroup('g1', STORE_A, StockReservationStatus.active, past(50), itemA, 2);
    db.addGroup('g2', STORE_A, StockReservationStatus.active, past(40), itemA, 2);
    db.addGroup('g3', STORE_B, StockReservationStatus.active, past(30), itemB, 2);
    db.addGroup('g4', STORE_A, StockReservationStatus.active, past(20), itemA, 2);
    db.addGroup('g5', STORE_B, StockReservationStatus.active, past(10), itemB, 2);

    // Non-eligible groups: unexpired active, confirmed, released
    db.addGroup('g-future-a', STORE_A, StockReservationStatus.active, future, itemA, 3);
    db.addGroup('g-future-b', STORE_B, StockReservationStatus.active, future, itemB, 2);
    db.addGroup('g-confirmed', STORE_A, StockReservationStatus.confirmed, past(100), itemA, 3);
    db.addGroup('g-released', STORE_B, StockReservationStatus.released, past(100), itemB, 2);

    const prisma = db.makePrismaInstance();
    const audit = new AuditService(prisma);
    const reservationsService = new ReservationsService(prisma, audit);
    const scheduler = new ReservationExpiryScheduler(makeConfig(), prisma, reservationsService);

    const summary = await scheduler.runSweep();
    expect(summary).toEqual({
      skipped: false,
      batchesProcessed: 3,
      expiredGroupCount: 5,
      expiredDetachedCheckoutCount: 0,
      failed: false,
    });

    // Overdue active groups expired; protected groups untouched
    for (const id of ['g1', 'g2', 'g3', 'g4', 'g5']) {
      expect(db.groups.get(id)?.status).toBe(StockReservationStatus.expired);
    }
    expect(db.groups.get('g-future-a')?.status).toBe(StockReservationStatus.active);
    expect(db.groups.get('g-future-b')?.status).toBe(StockReservationStatus.active);
    expect(db.groups.get('g-confirmed')?.status).toBe(StockReservationStatus.confirmed);
    expect(db.groups.get('g-released')?.status).toBe(StockReservationStatus.released);

    // Reserved & available stock updated accurately without changing onHand
    expect(db.inventoryItems.get(itemA)).toMatchObject({ onHand: 30, reserved: 6, available: 24 });
    expect(db.inventoryItems.get(itemB)).toMatchObject({ onHand: 20, reserved: 2, available: 18 });
    expect(db.auditLogs).toHaveLength(5);

    // Repeated execution is idempotent
    const secondSweep = await scheduler.runSweep();
    expect(secondSweep).toEqual({
      skipped: false,
      batchesProcessed: 1,
      expiredGroupCount: 0,
      expiredDetachedCheckoutCount: 0,
      failed: false,
    });
    expect(db.inventoryItems.get(itemA)?.reserved).toBe(6);
  });

  it('prevents overlapping sweeps on one instance and coordinates multiple instances via SKIP LOCKED', async () => {
    const db = createExpiryTestPrisma();
    const itemA = '80000000-0000-4000-8000-000000000001';
    db.addItem(itemA, STORE_A, 20, 8);
    const past = new Date(Date.now() - 10_000);
    db.addGroup('g1', STORE_A, StockReservationStatus.active, past, itemA, 2);
    db.addGroup('g2', STORE_A, StockReservationStatus.active, past, itemA, 2);
    db.addGroup('g3', STORE_A, StockReservationStatus.active, past, itemA, 2);
    db.addGroup('g4', STORE_A, StockReservationStatus.active, past, itemA, 2);

    const prismaA = db.makePrismaInstance(25);
    const prismaB = db.makePrismaInstance(25);
    const serviceA = new ReservationsService(prismaA, new AuditService(prismaA));
    const serviceB = new ReservationsService(prismaB, new AuditService(prismaB));

    const config = makeConfig({ RESERVATION_EXPIRY_BATCH_SIZE: 2 });
    const schedulerA = new ReservationExpiryScheduler(config, prismaA, serviceA);
    const schedulerB = new ReservationExpiryScheduler(config, prismaB, serviceB);

    // Same-instance overlapping triggers skip the second call while first is running
    const [sameInst1, sameInst2] = await Promise.all([
      schedulerA.runSweep(),
      schedulerA.runSweep(),
    ]);
    expect(sameInst1.skipped).toBe(false);
    expect(sameInst2).toMatchObject({ skipped: true, reason: 'already_running' });

    // Re-add 4 overdue groups and race TWO separate app instances concurrently
    db.addItem(itemA, STORE_A, 20, 8);
    db.addGroup('g5', STORE_A, StockReservationStatus.active, past, itemA, 2);
    db.addGroup('g6', STORE_A, StockReservationStatus.active, past, itemA, 2);
    db.addGroup('g7', STORE_A, StockReservationStatus.active, past, itemA, 2);
    db.addGroup('g8', STORE_A, StockReservationStatus.active, past, itemA, 2);

    const [workerA, workerB] = await Promise.all([schedulerA.runSweep(), schedulerB.runSweep()]);
    expect(workerA.expiredGroupCount + workerB.expiredGroupCount).toBe(4);
    expect(db.inventoryItems.get(itemA)).toMatchObject({ onHand: 20, reserved: 0, available: 20 });
  });

  it('handles batch failures atomically without corrupting stock and retries cleanly on next run', async () => {
    const db = createExpiryTestPrisma();
    const itemA = '80000000-0000-4000-8000-000000000001';
    db.addItem(itemA, STORE_A, 15, 6);
    const past = (sec: number) => new Date(Date.now() - sec * 1000);
    db.addGroup('g1', STORE_A, StockReservationStatus.active, past(30), itemA, 2);
    db.addGroup('g2', STORE_A, StockReservationStatus.active, past(20), itemA, 2);
    db.addGroup('g3', STORE_A, StockReservationStatus.active, past(10), itemA, 2);

    const prisma = db.makePrismaInstance();
    const service = new ReservationsService(prisma, new AuditService(prisma));
    const scheduler = new ReservationExpiryScheduler(
      makeConfig({ RESERVATION_EXPIRY_BATCH_SIZE: 2 }),
      prisma,
      service,
    );

    // First batch (2 groups: g1, g2) commits; fail on batch 2 (g3)
    const origExpireBatch = service.expireExpiredReservationGroupsBatch.bind(service);
    let callNum = 0;
    vi.spyOn(service, 'expireExpiredReservationGroupsBatch').mockImplementation(async (size) => {
      callNum += 1;
      if (callNum === 2) {
        db.triggerNextBatchFailure();
      }
      return origExpireBatch(size);
    });

    const firstSweep = await scheduler.runSweep();
    expect(firstSweep).toEqual({
      skipped: false,
      batchesProcessed: 1,
      expiredGroupCount: 2,
      expiredDetachedCheckoutCount: 0,
      failed: true,
    });
    // Batch 1 committed cleanly; batch 2 rolled back completely leaving g3 active with reserved=2
    expect(db.groups.get('g1')?.status).toBe(StockReservationStatus.expired);
    expect(db.groups.get('g2')?.status).toBe(StockReservationStatus.expired);
    expect(db.groups.get('g3')?.status).toBe(StockReservationStatus.active);
    expect(db.inventoryItems.get(itemA)).toMatchObject({ onHand: 15, reserved: 2, available: 13 });

    // Next scheduled retry processes remaining g3 cleanly
    const retrySweep = await scheduler.runSweep();
    expect(retrySweep).toEqual({
      skipped: false,
      batchesProcessed: 1,
      expiredGroupCount: 1,
      expiredDetachedCheckoutCount: 0,
      failed: false,
    });
    expect(db.groups.get('g3')?.status).toBe(StockReservationStatus.expired);
    expect(db.inventoryItems.get(itemA)).toMatchObject({ onHand: 15, reserved: 0, available: 15 });
  });

  it('starts safely on interval ticks, never blocks bootstrap, and awaits active sweep on graceful shutdown', async () => {
    vi.useFakeTimers();

    // Missing DB configuration skips without throwing at startup
    const unconfiguredPrisma = {
      isConfigured: () => false,
    } as unknown as PrismaService;
    const unconfiguredScheduler = new ReservationExpiryScheduler(
      makeConfig(),
      unconfiguredPrisma,
      {} as ReservationsService,
    );
    expect(() => unconfiguredScheduler.onApplicationBootstrap()).not.toThrow();
    expect(await unconfiguredScheduler.runSweep()).toEqual({
      skipped: true,
      reason: 'database_not_configured',
      batchesProcessed: 0,
      expiredGroupCount: 0,
      expiredDetachedCheckoutCount: 0,
      failed: false,
    });

    // Broken ConfigService does not throw / block API bootstrap
    const brokenConfig = {
      get: () => {
        throw new Error('Config read failure');
      },
    } as unknown as ConfigService<ValidatedEnv, true>;
    const resilientScheduler = new ReservationExpiryScheduler(
      brokenConfig,
      unconfiguredPrisma,
      {} as ReservationsService,
    );
    expect(() => resilientScheduler.onApplicationBootstrap()).not.toThrow();

    // Active interval trigger + graceful shutdown awaiting in-flight batch
    const db = createExpiryTestPrisma();
    const itemA = '80000000-0000-4000-8000-000000000001';
    db.addItem(itemA, STORE_A, 10, 3);
    db.addGroup(
      'g-timer',
      STORE_A,
      StockReservationStatus.active,
      new Date(Date.now() - 5000),
      itemA,
      3,
    );

    let releaseInFlight!: () => void;
    const inFlightGate = new Promise<void>((resolve) => {
      releaseInFlight = resolve;
    });
    const prisma = db.makePrismaInstance();
    const service = new ReservationsService(prisma, new AuditService(prisma));
    const origBatch = service.expireExpiredReservationGroupsBatch.bind(service);
    vi.spyOn(service, 'expireExpiredReservationGroupsBatch').mockImplementation(async (size) => {
      await inFlightGate;
      return origBatch(size);
    });

    const scheduler = new ReservationExpiryScheduler(
      makeConfig({ RESERVATION_EXPIRY_INTERVAL_MS: 5000 }),
      prisma,
      service,
    );
    scheduler.onApplicationBootstrap();

    vi.advanceTimersByTime(5000);
    let destroyResolved = false;
    const destroyPromise = scheduler.onModuleDestroy().then(() => {
      destroyResolved = true;
    });

    await Promise.resolve();
    expect(destroyResolved).toBe(false);

    releaseInFlight();
    await destroyPromise;
    expect(destroyResolved).toBe(true);
    expect(db.inventoryItems.get(itemA)?.reserved).toBe(0);
  });

  it('processes multiple bounded batches of overdue detached checkout sessions even when zero reservation groups are expired', async () => {
    const db = createExpiryTestPrisma();
    const past = (sec: number) => new Date(Date.now() - sec * 1000);
    const future = new Date(Date.now() + 300_000);

    // 5 overdue untracked/detached open sessions across stores (batchSize=2 -> 3 batches: 2+2+1)
    db.addCheckoutSession('cs-1', STORE_A, CheckoutSessionStatus.open, past(50));
    db.addCheckoutSession('cs-2', STORE_B, CheckoutSessionStatus.open, past(40));
    db.addCheckoutSession('cs-3', STORE_A, CheckoutSessionStatus.open, past(30));
    db.addCheckoutSession('cs-4', STORE_B, CheckoutSessionStatus.open, past(20));
    db.addCheckoutSession('cs-5', STORE_A, CheckoutSessionStatus.open, past(10));

    // Protected checkout sessions: unexpired, completed, cancelled, and overdue open WITH active reservation group
    db.addCheckoutSession('cs-future', STORE_A, CheckoutSessionStatus.open, future);
    db.addCheckoutSession('cs-completed', STORE_A, CheckoutSessionStatus.completed, past(100));
    db.addCheckoutSession('cs-cancelled', STORE_B, CheckoutSessionStatus.cancelled, past(100));
    db.addCheckoutSession('cs-has-active-group', STORE_A, CheckoutSessionStatus.open, past(100));
    const itemA = '80000000-0000-4000-8000-000000000001';
    db.addItem(itemA, STORE_A, 10, 2);
    db.addGroup(
      'g-future-linked',
      STORE_A,
      StockReservationStatus.active,
      future,
      itemA,
      2,
      'cs-has-active-group',
    );

    const prisma = db.makePrismaInstance();
    const service = new ReservationsService(prisma, new AuditService(prisma));
    const scheduler = new ReservationExpiryScheduler(
      makeConfig({ RESERVATION_EXPIRY_BATCH_SIZE: 2, RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN: 10 }),
      prisma,
      service,
    );

    const summary = await scheduler.runSweep();
    expect(summary).toEqual({
      skipped: false,
      batchesProcessed: 3,
      expiredGroupCount: 0,
      expiredDetachedCheckoutCount: 5,
      failed: false,
    });

    for (const id of ['cs-1', 'cs-2', 'cs-3', 'cs-4', 'cs-5']) {
      expect(db.checkoutSessions.get(id)?.status).toBe(CheckoutSessionStatus.expired);
    }
    expect(db.checkoutSessions.get('cs-future')?.status).toBe(CheckoutSessionStatus.open);
    expect(db.checkoutSessions.get('cs-completed')?.status).toBe(CheckoutSessionStatus.completed);
    expect(db.checkoutSessions.get('cs-cancelled')?.status).toBe(CheckoutSessionStatus.cancelled);
    expect(db.checkoutSessions.get('cs-has-active-group')?.status).toBe(CheckoutSessionStatus.open);
    expect(db.auditLogs.filter((a) => a['action'] === 'checkout.expired')).toHaveLength(5);
  });

  it('coordinates multiple scheduler instances concurrently across detached overdue checkout sessions via SKIP LOCKED', async () => {
    const db = createExpiryTestPrisma();
    const past = (sec: number) => new Date(Date.now() - sec * 1000);

    for (let i = 1; i <= 6; i += 1) {
      db.addCheckoutSession(`cs-conc-${i}`, STORE_A, CheckoutSessionStatus.open, past(i * 10));
    }

    const prismaA = db.makePrismaInstance(25);
    const prismaB = db.makePrismaInstance(25);
    const serviceA = new ReservationsService(prismaA, new AuditService(prismaA));
    const serviceB = new ReservationsService(prismaB, new AuditService(prismaB));
    const config = makeConfig({
      RESERVATION_EXPIRY_BATCH_SIZE: 2,
      RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN: 10,
    });

    const schedulerA = new ReservationExpiryScheduler(config, prismaA, serviceA);
    const schedulerB = new ReservationExpiryScheduler(config, prismaB, serviceB);

    const [workerA, workerB] = await Promise.all([schedulerA.runSweep(), schedulerB.runSweep()]);
    expect(workerA.failed).toBe(false);
    expect(workerB.failed).toBe(false);
    expect(workerA.expiredDetachedCheckoutCount + workerB.expiredDetachedCheckoutCount).toBe(6);

    for (let i = 1; i <= 6; i += 1) {
      expect(db.checkoutSessions.get(`cs-conc-${i}`)?.status).toBe(CheckoutSessionStatus.expired);
    }
    expect(db.auditLogs.filter((a) => a['action'] === 'checkout.expired')).toHaveLength(6);
  });

  it('halts multi-batch detached expiry cleanly on shutdown while awaiting in-flight batch', async () => {
    const db = createExpiryTestPrisma();
    const past = (sec: number) => new Date(Date.now() - sec * 1000);

    for (let i = 1; i <= 4; i += 1) {
      db.addCheckoutSession(`cs-sd-${i}`, STORE_A, CheckoutSessionStatus.open, past(50 - i * 10));
    }

    let notifyBatch1Started!: () => void;
    const batch1Started = new Promise<void>((resolve) => {
      notifyBatch1Started = resolve;
    });
    let releaseBatch1!: () => void;
    const batch1Gate = new Promise<void>((resolve) => {
      releaseBatch1 = resolve;
    });

    const prisma = db.makePrismaInstance();
    const service = new ReservationsService(prisma, new AuditService(prisma));
    const origBatch = service.expireExpiredReservationGroupsBatch.bind(service);
    let callCount = 0;
    vi.spyOn(service, 'expireExpiredReservationGroupsBatch').mockImplementation(async (size) => {
      callCount += 1;
      if (callCount === 1) {
        notifyBatch1Started();
        await batch1Gate;
      }
      return origBatch(size);
    });

    const scheduler = new ReservationExpiryScheduler(
      makeConfig({ RESERVATION_EXPIRY_BATCH_SIZE: 2, RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN: 10 }),
      prisma,
      service,
    );

    const sweepPromise = scheduler.runSweep();
    await batch1Started;

    let destroyResolved = false;
    const destroyPromise = scheduler.onModuleDestroy().then(() => {
      destroyResolved = true;
    });

    await Promise.resolve();
    expect(destroyResolved).toBe(false);

    releaseBatch1();
    const [sweepSummary] = await Promise.all([sweepPromise, destroyPromise]);

    expect(destroyResolved).toBe(true);
    expect(sweepSummary).toEqual({
      skipped: false,
      batchesProcessed: 1,
      expiredGroupCount: 0,
      expiredDetachedCheckoutCount: 2,
      failed: false,
    });
    expect(callCount).toBe(1);
    expect(db.checkoutSessions.get('cs-sd-1')?.status).toBe(CheckoutSessionStatus.expired);
    expect(db.checkoutSessions.get('cs-sd-2')?.status).toBe(CheckoutSessionStatus.expired);
    expect(db.checkoutSessions.get('cs-sd-3')?.status).toBe(CheckoutSessionStatus.open);
    expect(db.checkoutSessions.get('cs-sd-4')?.status).toBe(CheckoutSessionStatus.open);
  });
});
