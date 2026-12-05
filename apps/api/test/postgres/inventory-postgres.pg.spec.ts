import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  InventoryMovementReason,
  MemberStatus,
  Prisma,
  ProductStatus,
  StockReservationStatus,
  StoreRole,
  StoreStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../../src/common/constants/error-codes';
import { validateEnv, ValidatedEnv } from '../../src/config/env.validation';
import { PrismaService } from '../../src/database/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { InventoryAdjustmentOperation } from '../../src/modules/inventory/dto/adjust-inventory.dto';
import { InventoryService } from '../../src/modules/inventory/inventory.service';
import { ReservationExpiryScheduler } from '../../src/modules/inventory/reservation-expiry.scheduler';
import { ReservationsService } from '../../src/modules/inventory/reservations.service';
import { assertSafeTestPostgresUrl, createIsolatedPostgresClient } from './pg-test-harness';

const INTEGRATION_URL = assertSafeTestPostgresUrl(
  process.env['INTEGRATION_DATABASE_URL'],
  process.env['RUN_PG_INTEGRATION_TESTS'],
  process.env['DATABASE_URL'],
);

const EMPTY_AUDIT_META = { ipAddress: null, userAgent: null };

async function expectPostgresPermissionDenied(
  tx: Prisma.TransactionClient,
  label: string,
  operation: () => Promise<unknown>,
): Promise<void> {
  await tx.$executeRawUnsafe('SAVEPOINT server_only_read_sp');
  let capturedError: unknown;
  try {
    await operation();
  } catch (error: unknown) {
    capturedError = error;
  }
  await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT server_only_read_sp');
  await tx.$executeRawUnsafe('RELEASE SAVEPOINT server_only_read_sp');

  const sqlState =
    capturedError instanceof Prisma.PrismaClientKnownRequestError &&
    typeof capturedError.meta?.['code'] === 'string'
      ? capturedError.meta['code']
      : undefined;
  expect(capturedError, `${label} must be rejected`).toBeDefined();
  expect(sqlState, `${label} must fail with PostgreSQL 42501`).toBe('42501');
}

function makeSchedulerConfig(
  overrides: Record<string, unknown> = {},
): ConfigService<ValidatedEnv, true> {
  const env = validateEnv({
    NODE_ENV: 'development',
    RESERVATION_EXPIRY_ENABLED: true,
    RESERVATION_EXPIRY_INTERVAL_MS: 60_000,
    RESERVATION_EXPIRY_BATCH_SIZE: 2,
    RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN: 10,
    ...overrides,
  });
  return {
    get: <K extends keyof ValidatedEnv>(key: K) => env[key],
  } as ConfigService<ValidatedEnv, true>;
}

describe('Module 5: Live PostgreSQL 17 Concurrency, Transactions, Invariants & Scheduler Integration', () => {
  let connA: ReturnType<typeof createIsolatedPostgresClient>;
  let connB: ReturnType<typeof createIsolatedPostgresClient>;

  let inventoryServiceA: InventoryService;
  let reservationsServiceA: ReservationsService;
  let reservationsServiceB: ReservationsService;
  let schedulerA: ReservationExpiryScheduler;
  let schedulerB: ReservationExpiryScheduler;

  beforeAll(async () => {
    connA = createIsolatedPostgresClient(INTEGRATION_URL);
    connB = createIsolatedPostgresClient(INTEGRATION_URL);
    await Promise.all([connA.$connect(), connB.$connect()]);

    const prismaA = connA as unknown as PrismaService;
    const prismaB = connB as unknown as PrismaService;
    const auditA = new AuditService(prismaA);
    const auditB = new AuditService(prismaB);

    inventoryServiceA = new InventoryService(prismaA, auditA);
    reservationsServiceA = new ReservationsService(prismaA, auditA);
    reservationsServiceB = new ReservationsService(prismaB, auditB);
    schedulerA = new ReservationExpiryScheduler(
      makeSchedulerConfig(),
      prismaA,
      reservationsServiceA,
    );
    schedulerB = new ReservationExpiryScheduler(
      makeSchedulerConfig(),
      prismaB,
      reservationsServiceB,
    );
  });

  beforeEach(async () => {
    await connA.$executeRawUnsafe(
      `TRUNCATE TABLE
        public.stock_reservations,
        public.stock_reservation_groups,
        public.inventory_movements,
        public.inventory_items,
        public.checkout_sessions,
        public.carts,
        public.product_variants,
        public.products,
        public.store_members,
        public.stores,
        public.users,
        public.audit_logs,
        auth.users
      RESTART IDENTITY CASCADE`,
    );
  });

  afterAll(async () => {
    await Promise.all([connA?.$disconnect(), connB?.$disconnect()]);
  });

  async function seedStoreWithVariants(slugSuffix = randomUUID().slice(0, 8)) {
    const ownerId = randomUUID();
    const storeId = randomUUID();
    const productId = randomUUID();
    const variantAId = randomUUID();
    const variantBId = randomUUID();

    await connA.$executeRaw`INSERT INTO auth.users (id, email) VALUES (${ownerId}::uuid, ${`owner-${slugSuffix}@test.local`})`;
    await connA.user.create({
      data: {
        id: ownerId,
        email: `owner-${slugSuffix}@test.local`,
        fullName: 'Test Owner',
      },
    });
    await connA.store.create({
      data: {
        id: storeId,
        ownerId,
        name: `Test Store ${slugSuffix}`,
        slug: `test-store-${slugSuffix}`,
        status: StoreStatus.active,
      },
    });
    await connA.storeMember.create({
      data: {
        storeId,
        userId: ownerId,
        role: StoreRole.owner,
        status: MemberStatus.active,
      },
    });
    await connA.product.create({
      data: {
        id: productId,
        storeId,
        title: `Test Product ${slugSuffix}`,
        slug: `test-product-${slugSuffix}`,
        status: ProductStatus.active,
        basePrice: new Prisma.Decimal('499.00'),
      },
    });
    await connA.productVariant.create({
      data: {
        id: variantAId,
        storeId,
        productId,
        title: 'Variant A',
        sku: `SKU-A-${slugSuffix}`,
        price: new Prisma.Decimal('499.00'),
        isDefault: true,
      },
    });
    await connA.productVariant.create({
      data: {
        id: variantBId,
        storeId,
        productId,
        title: 'Variant B',
        sku: `SKU-B-${slugSuffix}`,
        price: new Prisma.Decimal('599.00'),
        isDefault: false,
      },
    });

    const cart = await connA.cart.create({ data: { storeId } });
    const checkoutSession = await connA.checkoutSession.create({
      data: {
        storeId,
        cartId: cart.id,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });

    return {
      ownerId,
      storeId,
      productId,
      variantAId,
      variantBId,
      checkoutSessionId: checkoutSession.id,
    };
  }

  describe('A. Real PostgreSQL Concurrency (Separate Connections)', () => {
    it('prevents overselling when two separate connections race with different idempotency keys', async () => {
      const { ownerId, storeId, variantAId } = await seedStoreWithVariants('race-diff');
      const item = await inventoryServiceA.initializeVariantInventory(
        ownerId,
        storeId,
        variantAId,
        { onHand: 5 },
        EMPTY_AUDIT_META,
      );

      const results = await Promise.allSettled([
        reservationsServiceA.createReservationGroup(
          ownerId,
          storeId,
          { idempotencyKey: 'diff-key-1', items: [{ inventoryItemId: item.id, quantity: 4 }] },
          undefined,
          EMPTY_AUDIT_META,
        ),
        reservationsServiceB.createReservationGroup(
          ownerId,
          storeId,
          { idempotencyKey: 'diff-key-2', items: [{ inventoryItemId: item.id, quantity: 4 }] },
          undefined,
          EMPTY_AUDIT_META,
        ),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
        response: { code: ERROR_CODES.INSUFFICIENT_STOCK },
      });

      const dbItem = await connA.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
      expect(dbItem).toMatchObject({ onHand: 5, reserved: 4, available: 1 });
      expect(await connA.stockReservationGroup.count({ where: { storeId } })).toBe(1);
      expect(await connA.stockReservation.count({ where: { storeId } })).toBe(1);
    });

    it('serializes concurrent same-idempotency-key requests cleanly without misreporting INSUFFICIENT_STOCK', async () => {
      const { ownerId, storeId, variantAId } = await seedStoreWithVariants('race-same');
      const item = await inventoryServiceA.initializeVariantInventory(
        ownerId,
        storeId,
        variantAId,
        { onHand: 5 },
        EMPTY_AUDIT_META,
      );

      const [resA, resB] = await Promise.all([
        reservationsServiceA.createReservationGroup(
          ownerId,
          storeId,
          { idempotencyKey: 'same-race-key', items: [{ inventoryItemId: item.id, quantity: 5 }] },
          undefined,
          EMPTY_AUDIT_META,
        ),
        reservationsServiceB.createReservationGroup(
          ownerId,
          storeId,
          { idempotencyKey: 'same-race-key', items: [{ variantId: variantAId, quantity: 5 }] },
          undefined,
          EMPTY_AUDIT_META,
        ),
      ]);

      expect(resA.id).toBe(resB.id);
      const dbItem = await connA.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
      expect(dbItem).toMatchObject({ onHand: 5, reserved: 5, available: 0 });
      expect(await connA.stockReservationGroup.count({ where: { storeId } })).toBe(1);
      expect(
        await connA.auditLog.count({
          where: { storeId, action: 'inventory_reservation.created' },
        }),
      ).toBe(1);
    });

    it('handles concurrent confirmation vs release cleanly and prevents reversed-order multi-item deadlocks', async () => {
      const { ownerId, storeId, variantAId, variantBId } =
        await seedStoreWithVariants('lock-order');
      const itemA = await inventoryServiceA.initializeVariantInventory(
        ownerId,
        storeId,
        variantAId,
        { onHand: 10 },
        EMPTY_AUDIT_META,
      );
      const itemB = await inventoryServiceA.initializeVariantInventory(
        ownerId,
        storeId,
        variantBId,
        { onHand: 10 },
        EMPTY_AUDIT_META,
      );

      // Reversed item order across two separate connections must not deadlock
      const [g1, g2] = await Promise.all([
        reservationsServiceA.createReservationGroup(
          ownerId,
          storeId,
          {
            idempotencyKey: 'order-ab',
            items: [
              { inventoryItemId: itemA.id, quantity: 3 },
              { inventoryItemId: itemB.id, quantity: 4 },
            ],
          },
          undefined,
          EMPTY_AUDIT_META,
        ),
        reservationsServiceB.createReservationGroup(
          ownerId,
          storeId,
          {
            idempotencyKey: 'order-ba',
            items: [
              { inventoryItemId: itemB.id, quantity: 3 },
              { inventoryItemId: itemA.id, quantity: 4 },
            ],
          },
          undefined,
          EMPTY_AUDIT_META,
        ),
      ]);

      expect(g1.status).toBe(StockReservationStatus.active);
      expect(g2.status).toBe(StockReservationStatus.active);

      // Race confirm vs release on g1 across connA and connB
      const outcome = await Promise.allSettled([
        reservationsServiceA.confirmReservationGroup(ownerId, storeId, g1.id, EMPTY_AUDIT_META),
        reservationsServiceB.releaseReservationGroup(ownerId, storeId, g1.id, EMPTY_AUDIT_META),
      ]);

      const winners = outcome.filter((r) => r.status === 'fulfilled');
      const losers = outcome.filter((r) => r.status === 'rejected');
      expect(winners).toHaveLength(1);
      expect(losers).toHaveLength(1);
      expect((losers[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);

      // Reconcile ledger SUM(delta) === onHand on both items
      for (const itemId of [itemA.id, itemB.id]) {
        const dbItem = await connA.inventoryItem.findUniqueOrThrow({ where: { id: itemId } });
        const sumAgg = await connA.inventoryMovement.aggregate({
          where: { inventoryItemId: itemId },
          _sum: { delta: true },
        });
        expect(sumAgg._sum.delta).toBe(dbItem.onHand);
        expect(dbItem.available).toBe(dbItem.onHand - dbItem.reserved);
      }
    });
  });

  describe('B. Transaction Integrity & Rollback', () => {
    it('rolls back entire multi-item reservation on partial shortage and rolls back stock updates when audit fails', async () => {
      const { ownerId, storeId, variantAId, variantBId } =
        await seedStoreWithVariants('tx-rollback');
      const itemA = await inventoryServiceA.initializeVariantInventory(
        ownerId,
        storeId,
        variantAId,
        { onHand: 10 },
        EMPTY_AUDIT_META,
      );
      const itemB = await inventoryServiceA.initializeVariantInventory(
        ownerId,
        storeId,
        variantBId,
        { onHand: 1 },
        EMPTY_AUDIT_META,
      );

      // Multi-item partial shortage rolls back itemA reserved cleanly
      await expect(
        reservationsServiceA.createReservationGroup(
          ownerId,
          storeId,
          {
            idempotencyKey: 'multi-fail-1',
            items: [
              { inventoryItemId: itemA.id, quantity: 5 },
              { inventoryItemId: itemB.id, quantity: 2 },
            ],
          },
          undefined,
          EMPTY_AUDIT_META,
        ),
      ).rejects.toMatchObject({ response: { code: ERROR_CODES.INSUFFICIENT_STOCK } });

      expect(
        await connA.inventoryItem.findUniqueOrThrow({ where: { id: itemA.id } }),
      ).toMatchObject({ onHand: 10, reserved: 0, available: 10 });
      expect(await connA.stockReservationGroup.count({ where: { storeId } })).toBe(0);

      // Failed audit insert inside transaction rolls back adjustment + movement
      const failingAudit = {
        record: async () => {
          throw new Error('Simulated audit log failure');
        },
      } as unknown as AuditService;
      const inventoryWithFailingAudit = new InventoryService(
        connA as unknown as PrismaService,
        failingAudit,
      );

      await expect(
        inventoryWithFailingAudit.adjustInventory(
          ownerId,
          storeId,
          itemA.id,
          { operation: InventoryAdjustmentOperation.restock, quantity: 25 },
          EMPTY_AUDIT_META,
        ),
      ).rejects.toThrow('Simulated audit log failure');

      expect(
        await connA.inventoryItem.findUniqueOrThrow({ where: { id: itemA.id } }),
      ).toMatchObject({ onHand: 10, reserved: 0, available: 10 });
      expect(await connA.inventoryMovement.count({ where: { inventoryItemId: itemA.id } })).toBe(1);
    });
  });

  describe('C. PostgreSQL Triggers, Constraints, Immutability & Server-Only RLS', () => {
    it('enforces available trigger, CHECK constraints, movement immutability, unique constraints, and server-only RLS', async () => {
      const { ownerId, storeId, variantAId, checkoutSessionId } =
        await seedStoreWithVariants('db-invariants');

      // 1. Trigger syncs `available = on_hand - reserved` on INSERT and UPDATE even if caller supplies conflicting `available`
      const inserted = await connA.$queryRaw<Array<{ id: string; available: number }>>`
        INSERT INTO public.inventory_items (store_id, variant_id, on_hand, reserved, available)
        VALUES (${storeId}::uuid, ${variantAId}::uuid, 10, 3, 999)
        RETURNING id, available
      `;
      expect(inserted[0]?.available).toBe(7);

      const updated = await connA.$queryRaw<Array<{ available: number }>>`
        UPDATE public.inventory_items
        SET on_hand = 20, available = 0
        WHERE id = ${inserted[0]!.id}::uuid
        RETURNING available
      `;
      expect(updated[0]?.available).toBe(17);

      // 2. CHECK constraints block negative stock or reserved > on_hand
      await expect(
        connA.$executeRaw`UPDATE public.inventory_items SET on_hand = -1 WHERE id = ${inserted[0]!.id}::uuid`,
      ).rejects.toThrow();
      await expect(
        connA.$executeRaw`UPDATE public.inventory_items SET reserved = 25 WHERE id = ${inserted[0]!.id}::uuid`,
      ).rejects.toThrow();

      // 3. Immutable inventory_movements trigger blocks UPDATE & DELETE
      const movement = await connA.inventoryMovement.create({
        data: {
          storeId,
          inventoryItemId: inserted[0]!.id,
          delta: 20,
          reason: InventoryMovementReason.initial,
          actorId: ownerId,
        },
      });
      await expect(
        connA.$executeRaw`UPDATE public.inventory_movements SET delta = 99 WHERE id = ${movement.id}::uuid`,
      ).rejects.toThrow(/immutable/i);
      await expect(
        connA.$executeRaw`DELETE FROM public.inventory_movements WHERE id = ${movement.id}::uuid`,
      ).rejects.toThrow(/immutable/i);

      // 4. Unique constraints on (store_id, idempotency_key) and active checkout_session_id
      const g = await reservationsServiceA.createReservationGroup(
        ownerId,
        storeId,
        {
          idempotencyKey: 'unique-group-key',
          checkoutSessionId,
          items: [{ inventoryItemId: inserted[0]!.id, quantity: 2 }],
        },
        undefined,
        EMPTY_AUDIT_META,
      );

      await expect(
        connA.$executeRaw`
          INSERT INTO public.stock_reservation_groups (store_id, idempotency_key, request_fingerprint, expires_at)
          VALUES (${storeId}::uuid, 'unique-group-key', 'other-fp', now() + interval '10 minutes')
        `,
      ).rejects.toThrow();

      await expect(
        connA.$executeRaw`
          INSERT INTO public.stock_reservation_groups (store_id, checkout_session_id, idempotency_key, request_fingerprint, status, expires_at)
          VALUES (${storeId}::uuid, ${checkoutSessionId}::uuid, 'another-key', 'fp-2', 'active'::public.stock_reservation_status, now() + interval '10 minutes')
        `,
      ).rejects.toThrow();

      // 5. Server-only RLS posture for stock_reservation_groups & stock_reservations
      await connA.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE authenticated');
        await tx.$executeRaw`SELECT set_config('request.jwt.claim.sub', ${ownerId}, true)`;

        // These server-only tables deny SELECT at the PostgreSQL grant layer (42501),
        // rather than returning zero rows through RLS.
        await expectPostgresPermissionDenied(
          tx,
          'authenticated SELECT stock_reservation_groups',
          () =>
            tx.$queryRaw<Array<{ id: string }>>`
              SELECT id FROM public.stock_reservation_groups WHERE store_id = ${storeId}::uuid
            `,
        );
        await expectPostgresPermissionDenied(
          tx,
          'authenticated SELECT stock_reservations',
          () =>
            tx.$queryRaw<Array<{ id: string }>>`
              SELECT id FROM public.stock_reservations WHERE store_id = ${storeId}::uuid
            `,
        );

        const memberItems = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM public.inventory_items WHERE store_id = ${storeId}::uuid
        `;
        expect(memberItems).toHaveLength(1);
      });

      // Run expected RLS write denial in its own transaction so Postgres 25P02 aborted-tx state rolls back cleanly.
      await expect(
        connA.$transaction(async (tx) => {
          await tx.$executeRawUnsafe('SET LOCAL ROLE authenticated');
          await tx.$executeRaw`SELECT set_config('request.jwt.claim.sub', ${ownerId}, true)`;
          await tx.$executeRaw`
            INSERT INTO public.stock_reservation_groups (store_id, idempotency_key, request_fingerprint, expires_at)
            VALUES (${storeId}::uuid, 'client-rls-blocked', 'fp', now() + interval '5 minutes')
          `;
        }),
      ).rejects.toThrow();

      // Confirm group works cleanly after RLS read check
      const confirmed = await reservationsServiceA.confirmReservationGroup(
        ownerId,
        storeId,
        g.id,
        EMPTY_AUDIT_META,
      );
      expect(confirmed.status).toBe(StockReservationStatus.confirmed);
    });
  });

  describe('D. Concurrent Multi-Instance Scheduler (SKIP LOCKED)', () => {
    it('processes expired backlog cleanly across two independent scheduler instances without double-releasing', async () => {
      const storeOne = await seedStoreWithVariants('sched-a');
      const storeTwo = await seedStoreWithVariants('sched-b');

      const item1 = await inventoryServiceA.initializeVariantInventory(
        storeOne.ownerId,
        storeOne.storeId,
        storeOne.variantAId,
        { onHand: 30 },
        EMPTY_AUDIT_META,
      );
      const item2 = await inventoryServiceA.initializeVariantInventory(
        storeTwo.ownerId,
        storeTwo.storeId,
        storeTwo.variantAId,
        { onHand: 20 },
        EMPTY_AUDIT_META,
      );

      // Reserve 6 overdue groups (qty 2 each = 12) + 1 unexpired active group + 1 confirmed + 1 released
      const overdueIds: string[] = [];
      for (let i = 0; i < 6; i += 1) {
        const target =
          i % 2 === 0 ? { store: storeOne, item: item1 } : { store: storeTwo, item: item2 };
        const group = await reservationsServiceA.createReservationGroup(
          target.store.ownerId,
          target.store.storeId,
          {
            idempotencyKey: `overdue-${i}`,
            items: [{ inventoryItemId: target.item.id, quantity: 2 }],
          },
          undefined,
          EMPTY_AUDIT_META,
        );
        overdueIds.push(group.id);
      }

      // Set expires_at in the past for the 6 overdue groups
      await connA.$executeRaw`
        UPDATE public.stock_reservation_groups
        SET expires_at = now() - interval '5 minutes'
        WHERE id = ANY(${overdueIds}::uuid[])
      `;

      const unexpired = await reservationsServiceA.createReservationGroup(
        storeOne.ownerId,
        storeOne.storeId,
        {
          idempotencyKey: 'unexpired-1',
          ttlSeconds: 3600,
          items: [{ inventoryItemId: item1.id, quantity: 3 }],
        },
        undefined,
        EMPTY_AUDIT_META,
      );

      const toConfirm = await reservationsServiceA.createReservationGroup(
        storeOne.ownerId,
        storeOne.storeId,
        {
          idempotencyKey: 'confirmed-1',
          items: [{ inventoryItemId: item1.id, quantity: 4 }],
        },
        undefined,
        EMPTY_AUDIT_META,
      );
      await reservationsServiceA.confirmReservationGroup(
        storeOne.ownerId,
        storeOne.storeId,
        toConfirm.id,
        EMPTY_AUDIT_META,
      );

      const toRelease = await reservationsServiceA.createReservationGroup(
        storeTwo.ownerId,
        storeTwo.storeId,
        {
          idempotencyKey: 'released-1',
          items: [{ inventoryItemId: item2.id, quantity: 3 }],
        },
        undefined,
        EMPTY_AUDIT_META,
      );
      await reservationsServiceA.releaseReservationGroup(
        storeTwo.ownerId,
        storeTwo.storeId,
        toRelease.id,
        EMPTY_AUDIT_META,
      );

      // Run two independent scheduler instances concurrently using separate Prisma connections
      const [sweepA, sweepB] = await Promise.all([schedulerA.runSweep(), schedulerB.runSweep()]);

      expect(sweepA.failed).toBe(false);
      expect(sweepB.failed).toBe(false);
      expect(sweepA.expiredGroupCount + sweepB.expiredGroupCount).toBe(6);

      // Verify exact final stock & statuses in PostgreSQL
      const finalItem1 = await connA.inventoryItem.findUniqueOrThrow({ where: { id: item1.id } });
      const finalItem2 = await connA.inventoryItem.findUniqueOrThrow({ where: { id: item2.id } });

      expect(finalItem1).toMatchObject({ onHand: 26, reserved: 3, available: 23 });
      expect(finalItem2).toMatchObject({ onHand: 20, reserved: 0, available: 20 });

      expect(
        (await connA.stockReservationGroup.findUniqueOrThrow({ where: { id: unexpired.id } }))
          .status,
      ).toBe(StockReservationStatus.active);
      expect(
        (await connA.stockReservationGroup.findUniqueOrThrow({ where: { id: toConfirm.id } }))
          .status,
      ).toBe(StockReservationStatus.confirmed);
      expect(
        (await connA.stockReservationGroup.findUniqueOrThrow({ where: { id: toRelease.id } }))
          .status,
      ).toBe(StockReservationStatus.released);

      // Subsequent sweep finds zero remaining overdue active groups
      const followUp = await schedulerA.runSweep();
      expect(followUp.expiredGroupCount).toBe(0);
    });
  });
});
