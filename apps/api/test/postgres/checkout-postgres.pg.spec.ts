import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CartStatus,
  CheckoutSessionStatus,
  InventoryMovementReason,
  PlatformRole,
  Prisma,
  ProductStatus,
  StockReservationStatus,
  StoreStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../../src/common/constants/error-codes';
import { AuthenticatedUser } from '../../src/common/interfaces/authenticated-user.interface';
import { validateEnv, ValidatedEnv } from '../../src/config/env.validation';
import { PrismaService } from '../../src/database/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { StorefrontCartService } from '../../src/modules/cart/storefront-cart.service';
import { StorefrontCustomerHelper } from '../../src/modules/cart/storefront-customer.helper';
import { CheckoutService } from '../../src/modules/checkout/checkout.service';
import { CheckoutSessionResponseDto } from '../../src/modules/checkout/dto/checkout.dto';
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

describe('Module 6: Live PostgreSQL 17 Cart, Checkout, Price Snapshot & Atomic Reservation Integration', () => {
  let connA: ReturnType<typeof createIsolatedPostgresClient>;
  let connB: ReturnType<typeof createIsolatedPostgresClient>;

  let inventoryServiceA: InventoryService;
  let reservationsServiceA: ReservationsService;
  let reservationsServiceB: ReservationsService;
  let cartServiceA: StorefrontCartService;
  let cartServiceB: StorefrontCartService;
  let checkoutServiceA: CheckoutService;
  let checkoutServiceB: CheckoutService;
  let schedulerA: ReservationExpiryScheduler;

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

    const helperA = new StorefrontCustomerHelper(prismaA);
    const helperB = new StorefrontCustomerHelper(prismaB);

    cartServiceA = new StorefrontCartService(prismaA, auditA, helperA, reservationsServiceA);
    cartServiceB = new StorefrontCartService(prismaB, auditB, helperB, reservationsServiceB);

    checkoutServiceA = new CheckoutService(prismaA, auditA, helperA, reservationsServiceA);
    checkoutServiceB = new CheckoutService(prismaB, auditB, helperB, reservationsServiceB);

    schedulerA = new ReservationExpiryScheduler(
      makeSchedulerConfig(),
      prismaA,
      reservationsServiceA,
    );
  });

  beforeEach(async () => {
    await connA.$executeRawUnsafe(
      `TRUNCATE TABLE
        public.audit_logs,
        public.stock_reservations,
        public.stock_reservation_groups,
        public.checkout_sessions,
        public.cart_items,
        public.carts,
        public.coupons,
        public.customer_addresses,
        public.customers,
        public.inventory_movements,
        public.inventory_items,
        public.product_variants,
        public.products,
        public.store_members,
        public.stores,
        public.users,
        auth.users
      RESTART IDENTITY CASCADE`,
    );
  });

  afterAll(async () => {
    await Promise.all([connA.$disconnect(), connB.$disconnect()]);
  });

  async function seedStoreWithCatalog() {
    const ownerId = randomUUID();
    const customer1UserId = randomUUID();
    const customer2UserId = randomUUID();
    const storeId = randomUUID();
    const storeSlug = `store-${storeId.slice(0, 8)}`;
    const productTrackedId = randomUUID();
    const productDigitalId = randomUUID();
    const variant1Id = randomUUID();
    const variant2Id = randomUUID();
    const variantDigitalId = randomUUID();

    await connA.$executeRaw`
      INSERT INTO auth.users (id, email)
      VALUES
        (${ownerId}::uuid, ${`owner-${ownerId}@example.com`}),
        (${customer1UserId}::uuid, ${`c1-${customer1UserId}@example.com`}),
        (${customer2UserId}::uuid, ${`c2-${customer2UserId}@example.com`})
    `;

    await connA.user.createMany({
      data: [
        { id: ownerId, email: `owner-${ownerId}@example.com`, platformRole: PlatformRole.user },
        {
          id: customer1UserId,
          email: `c1-${customer1UserId}@example.com`,
          platformRole: PlatformRole.user,
        },
        {
          id: customer2UserId,
          email: `c2-${customer2UserId}@example.com`,
          platformRole: PlatformRole.user,
        },
      ],
    });

    await connA.store.create({
      data: {
        id: storeId,
        ownerId,
        name: 'PG Checkout Store',
        slug: storeSlug,
        status: StoreStatus.active,
        defaultCurrency: 'INR',
      },
    });

    await connA.product.createMany({
      data: [
        {
          id: productTrackedId,
          storeId,
          title: 'Tracked Mug',
          slug: 'tracked-mug',
          status: ProductStatus.active,
          basePrice: new Prisma.Decimal('19.99'),
        },
        {
          id: productDigitalId,
          storeId,
          title: 'Digital Pack',
          slug: 'digital-pack',
          status: ProductStatus.active,
          basePrice: new Prisma.Decimal('9.99'),
        },
      ],
    });

    await connA.productVariant.createMany({
      data: [
        {
          id: variant1Id,
          storeId,
          productId: productTrackedId,
          title: 'White',
          sku: 'MUG-PG-1',
          price: new Prisma.Decimal('19.99'),
          isActive: true,
        },
        {
          id: variant2Id,
          storeId,
          productId: productTrackedId,
          title: 'Black',
          sku: 'MUG-PG-2',
          price: new Prisma.Decimal('24.99'),
          isActive: true,
        },
        {
          id: variantDigitalId,
          storeId,
          productId: productDigitalId,
          title: 'ZIP',
          sku: 'DIGI-PG-1',
          price: new Prisma.Decimal('9.99'),
          isActive: true,
        },
      ],
    });

    const inv1 = await inventoryServiceA.initializeVariantInventory(
      ownerId,
      storeId,
      variant1Id,
      { onHand: 3, trackInventory: true, lowStockThreshold: 1 },
      EMPTY_AUDIT_META,
    );
    const inv2 = await inventoryServiceA.initializeVariantInventory(
      ownerId,
      storeId,
      variant2Id,
      { onHand: 1, trackInventory: true, lowStockThreshold: 1 },
      EMPTY_AUDIT_META,
    );

    const user1: AuthenticatedUser = {
      id: customer1UserId,
      email: `c1-${customer1UserId}@example.com`,
      fullName: 'Customer One',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    };
    const user2: AuthenticatedUser = {
      id: customer2UserId,
      email: `c2-${customer2UserId}@example.com`,
      fullName: 'Customer Two',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    };

    return {
      storeId,
      storeSlug,
      variant1Id,
      variant2Id,
      variantDigitalId,
      inv1Id: inv1.id,
      inv2Id: inv2.id,
      user1,
      user2,
    };
  }

  const INLINE_ADDRESS = {
    recipientName: 'PG Tester',
    line1: '100 Postgres St',
    city: 'Bengaluru',
    state: 'KA',
    postalCode: '560001',
    countryCode: 'IN',
  };

  it('rolls back multi-item checkout completely if a later tracked item fails reservation in Postgres', async () => {
    const seed = await seedStoreWithCatalog();

    await cartServiceA.addItem(
      seed.storeSlug,
      seed.user1,
      undefined,
      { variantId: seed.variant1Id, quantity: 2 },
      EMPTY_AUDIT_META,
    );
    await cartServiceA.addItem(
      seed.storeSlug,
      seed.user1,
      undefined,
      { variantId: seed.variant2Id, quantity: 1 },
      EMPTY_AUDIT_META,
    );

    // Reduce variant2 stock to 0 after cart add so checkout fails mid-transaction
    await inventoryServiceA.adjustInventory(
      seed.user1.id,
      seed.storeId,
      seed.inv2Id,
      {
        operation: InventoryAdjustmentOperation.decrease,
        quantity: 1,
        reason: InventoryMovementReason.adjustment,
      },
      EMPTY_AUDIT_META,
    );

    await expect(
      checkoutServiceA.createCheckoutSession(
        seed.storeSlug,
        seed.user1,
        undefined,
        'pg-rollback-1',
        { shippingAddress: INLINE_ADDRESS },
        EMPTY_AUDIT_META,
      ),
    ).rejects.toMatchObject({
      response: { code: ERROR_CODES.INSUFFICIENT_STOCK },
    });

    const [checkoutCount, groupCount, inv1Row, inv2Row] = await Promise.all([
      connA.checkoutSession.count({ where: { storeId: seed.storeId } }),
      connA.stockReservationGroup.count({ where: { storeId: seed.storeId } }),
      connA.inventoryItem.findUniqueOrThrow({ where: { id: seed.inv1Id } }),
      connA.inventoryItem.findUniqueOrThrow({ where: { id: seed.inv2Id } }),
    ]);

    expect(checkoutCount).toBe(0);
    expect(groupCount).toBe(0);
    expect(inv1Row.reserved).toBe(0);
    expect(inv1Row.available).toBe(3);
    expect(inv2Row.reserved).toBe(0);
  });

  it('serializes racing checkouts across two Postgres connections without overselling or creating duplicate open sessions per cart', async () => {
    const seed = await seedStoreWithCatalog();

    // Two distinct customers each want qty=2 out of onHand=3
    await Promise.all([
      cartServiceA.addItem(
        seed.storeSlug,
        seed.user1,
        undefined,
        { variantId: seed.variant1Id, quantity: 2 },
        EMPTY_AUDIT_META,
      ),
      cartServiceB.addItem(
        seed.storeSlug,
        seed.user2,
        undefined,
        { variantId: seed.variant1Id, quantity: 2 },
        EMPTY_AUDIT_META,
      ),
    ]);

    const raceCandidates = [
      {
        user: seed.user1,
        promise: checkoutServiceA.createCheckoutSession(
          seed.storeSlug,
          seed.user1,
          undefined,
          'race-user-1',
          { shippingAddress: INLINE_ADDRESS },
          EMPTY_AUDIT_META,
        ),
      },
      {
        user: seed.user2,
        promise: checkoutServiceB.createCheckoutSession(
          seed.storeSlug,
          seed.user2,
          undefined,
          'race-user-2',
          { shippingAddress: INLINE_ADDRESS },
          EMPTY_AUDIT_META,
        ),
      },
    ];

    const outcomes = await Promise.all(
      raceCandidates.map(async (candidate) => {
        try {
          return {
            status: 'fulfilled' as const,
            user: candidate.user,
            value: await candidate.promise,
          };
        } catch (reason: unknown) {
          return {
            status: 'rejected' as const,
            user: candidate.user,
            reason,
          };
        }
      }),
    );

    const winners = outcomes.filter(
      (
        outcome,
      ): outcome is {
        status: 'fulfilled';
        user: AuthenticatedUser;
        value: CheckoutSessionResponseDto;
      } => outcome.status === 'fulfilled',
    );
    const losers = outcomes.filter(
      (
        outcome,
      ): outcome is {
        status: 'rejected';
        user: AuthenticatedUser;
        reason: unknown;
      } => outcome.status === 'rejected',
    );

    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);

    const winner = winners[0];
    const loser = losers[0];
    if (!winner || !loser) {
      throw new Error('Expected exactly one winning and one losing checkout race outcome');
    }

    expect(loser.reason).toBeInstanceOf(ConflictException);
    expect(loser.reason).toMatchObject({
      response: { code: ERROR_CODES.INSUFFICIENT_STOCK },
    });

    const winnerUser = winner.user;
    const loserUser = loser.user;
    const winnerCheckout = winner.value;

    const invAfterRace = await connA.inventoryItem.findUniqueOrThrow({
      where: { id: seed.inv1Id },
    });
    expect(invAfterRace.reserved).toBe(2);
    expect(invAfterRace.available).toBe(1);

    // Non-owner customer must not be allowed to read or cancel the winning checkout
    await expect(
      checkoutServiceB.getCheckoutSession(
        seed.storeSlug,
        loserUser,
        undefined,
        winnerCheckout.id,
        EMPTY_AUDIT_META,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      checkoutServiceB.cancelCheckoutSession(
        seed.storeSlug,
        loserUser,
        undefined,
        winnerCheckout.id,
        EMPTY_AUDIT_META,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Owning winning customer cancels their checkout so their cart can race against itself cleanly
    const cancelled = await checkoutServiceA.cancelCheckoutSession(
      seed.storeSlug,
      winnerUser,
      undefined,
      winnerCheckout.id,
      EMPTY_AUDIT_META,
    );
    expect(cancelled.status).toBe(CheckoutSessionStatus.cancelled);

    const invAfterCancel = await connA.inventoryItem.findUniqueOrThrow({
      where: { id: seed.inv1Id },
    });
    expect(invAfterCancel.reserved).toBe(0);
    expect(invAfterCancel.available).toBe(3);

    const sameCartRace = await Promise.allSettled([
      checkoutServiceA.createCheckoutSession(
        seed.storeSlug,
        winnerUser,
        undefined,
        'same-cart-key-a',
        { shippingAddress: INLINE_ADDRESS },
        EMPTY_AUDIT_META,
      ),
      checkoutServiceB.createCheckoutSession(
        seed.storeSlug,
        winnerUser,
        undefined,
        'same-cart-key-b',
        { shippingAddress: INLINE_ADDRESS },
        EMPTY_AUDIT_META,
      ),
    ]);

    const sameCartFulfilled = sameCartRace.filter((r) => r.status === 'fulfilled');
    const sameCartRejected = sameCartRace.filter((r) => r.status === 'rejected');
    expect(sameCartFulfilled).toHaveLength(1);
    expect(sameCartRejected).toHaveLength(1);
    expect((sameCartRejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);

    const openSessionsForCart = await connA.checkoutSession.count({
      where: {
        storeId: seed.storeId,
        cartId: winnerCheckout.cartId,
        status: CheckoutSessionStatus.open,
      },
    });
    expect(openSessionsForCart).toBe(1);
  });

  it('automatically expires both tracked and untracked overdue checkout sessions via ReservationExpiryScheduler', async () => {
    const seed = await seedStoreWithCatalog();

    await cartServiceA.addItem(
      seed.storeSlug,
      seed.user1,
      undefined,
      { variantId: seed.variant1Id, quantity: 2 },
      EMPTY_AUDIT_META,
    );
    await cartServiceB.addItem(
      seed.storeSlug,
      seed.user2,
      undefined,
      { variantId: seed.variantDigitalId, quantity: 1 },
      EMPTY_AUDIT_META,
    );

    const trackedCheckout = await checkoutServiceA.createCheckoutSession(
      seed.storeSlug,
      seed.user1,
      undefined,
      'exp-tracked',
      { shippingAddress: INLINE_ADDRESS, ttlSeconds: 30 },
      EMPTY_AUDIT_META,
    );
    const untrackedCheckout = await checkoutServiceB.createCheckoutSession(
      seed.storeSlug,
      seed.user2,
      undefined,
      'exp-untracked',
      { shippingAddress: INLINE_ADDRESS, ttlSeconds: 30 },
      EMPTY_AUDIT_META,
    );

    const past = new Date(Date.now() - 10_000);
    await connA.checkoutSession.updateMany({
      where: { id: { in: [trackedCheckout.id, untrackedCheckout.id] } },
      data: { expiresAt: past },
    });
    await connA.stockReservationGroup.updateMany({
      where: { checkoutSessionId: trackedCheckout.id },
      data: { expiresAt: past },
    });

    await schedulerA.runSweep();

    const [cs1, cs2, inv1, group] = await Promise.all([
      connA.checkoutSession.findUniqueOrThrow({ where: { id: trackedCheckout.id } }),
      connA.checkoutSession.findUniqueOrThrow({ where: { id: untrackedCheckout.id } }),
      connA.inventoryItem.findUniqueOrThrow({ where: { id: seed.inv1Id } }),
      connA.stockReservationGroup.findUniqueOrThrow({
        where: { id: trackedCheckout.reservationGroup!.groupId },
      }),
    ]);

    expect(cs1.status).toBe(CheckoutSessionStatus.expired);
    expect(cs2.status).toBe(CheckoutSessionStatus.expired);
    expect(group.status).toBe(StockReservationStatus.expired);
    expect(inv1.reserved).toBe(0);
    expect(inv1.available).toBe(3);
  });

  it('completes Module 7 handoff transactionally (lockOpenCheckoutForOrder -> confirmReservationGroup -> markCheckoutCompleted)', async () => {
    const seed = await seedStoreWithCatalog();

    await cartServiceA.addItem(
      seed.storeSlug,
      seed.user1,
      undefined,
      { variantId: seed.variant1Id, quantity: 2 },
      EMPTY_AUDIT_META,
    );

    // Update variant price -> verify 409 PRICE_CHANGED -> retry with acknowledgePriceChanges: true
    await connA.productVariant.update({
      where: { id: seed.variant1Id },
      data: { price: new Prisma.Decimal('22.50') },
    });

    await expect(
      checkoutServiceA.createCheckoutSession(
        seed.storeSlug,
        seed.user1,
        undefined,
        'handoff-1',
        { shippingAddress: INLINE_ADDRESS },
        EMPTY_AUDIT_META,
      ),
    ).rejects.toMatchObject({
      response: { code: ERROR_CODES.PRICE_CHANGED },
    });

    const checkout = await checkoutServiceA.createCheckoutSession(
      seed.storeSlug,
      seed.user1,
      undefined,
      'handoff-2',
      { shippingAddress: INLINE_ADDRESS, acknowledgePriceChanges: true },
      EMPTY_AUDIT_META,
    );
    expect(checkout.grandTotal).toBe('45.00');

    await connA.$transaction(async (tx) => {
      const txClient = tx as unknown as Prisma.TransactionClient;
      const locked = await checkoutServiceA.lockOpenCheckoutForOrder(
        txClient,
        seed.storeId,
        checkout.id,
      );
      expect(locked.activeReservationGroupIds).toHaveLength(1);

      for (const groupId of locked.activeReservationGroupIds) {
        await reservationsServiceA.confirmReservationGroup(
          seed.user1.id,
          seed.storeId,
          groupId,
          EMPTY_AUDIT_META,
          txClient,
        );
      }

      await checkoutServiceA.markCheckoutCompleted(
        txClient,
        seed.storeId,
        checkout.id,
        checkout.cartId,
      );
    });

    const [finalCheckout, finalCart, finalInv] = await Promise.all([
      connA.checkoutSession.findUniqueOrThrow({ where: { id: checkout.id } }),
      connA.cart.findUniqueOrThrow({ where: { id: checkout.cartId } }),
      connA.inventoryItem.findUniqueOrThrow({ where: { id: seed.inv1Id } }),
    ]);

    expect(finalCheckout.status).toBe(CheckoutSessionStatus.completed);
    expect(finalCart.status).toBe(CartStatus.converted);
    expect(finalInv.onHand).toBe(1);
    expect(finalInv.reserved).toBe(0);
    expect(finalInv.available).toBe(1);

    // Re-completing an already-completed checkout session must fail
    await expect(
      connA.$transaction((tx) =>
        checkoutServiceA.lockOpenCheckoutForOrder(
          tx as unknown as Prisma.TransactionClient,
          seed.storeId,
          checkout.id,
        ),
      ),
    ).rejects.toMatchObject({
      response: { code: ERROR_CODES.INVALID_CHECKOUT_STATE },
    });
  });

  it('serializes concurrent cart creation and addItem mutations across connections without PostgreSQL 25P02 aborts and blocks order handoff if reservation is released', async () => {
    const seed = await seedStoreWithCatalog();

    // Concurrent addItem on the very same customer cart across two connections
    await Promise.all([
      cartServiceA.addItem(
        seed.storeSlug,
        seed.user1,
        undefined,
        { variantId: seed.variant1Id, quantity: 1 },
        EMPTY_AUDIT_META,
      ),
      cartServiceB.addItem(
        seed.storeSlug,
        seed.user1,
        undefined,
        { variantId: seed.variant1Id, quantity: 2 },
        EMPTY_AUDIT_META,
      ),
    ]);

    const activeCartsCount = await connA.cart.count({
      where: { storeId: seed.storeId, status: CartStatus.active },
    });
    expect(activeCartsCount).toBe(1);

    const currentCart = await cartServiceA.getCurrentCart(seed.storeSlug, seed.user1, undefined);
    expect(currentCart.totalQuantity).toBe(3);

    const checkout = await checkoutServiceA.createCheckoutSession(
      seed.storeSlug,
      seed.user1,
      undefined,
      'pg-handoff-guard',
      { shippingAddress: INLINE_ADDRESS },
      EMPTY_AUDIT_META,
    );

    // Manually release the active reservation group while checkoutSession.status is still open
    await reservationsServiceB.releaseReservationGroup(
      seed.user1.id,
      seed.storeId,
      checkout.reservationGroup!.groupId,
      EMPTY_AUDIT_META,
    );

    // Module 7 handoff must refuse to complete the tracked checkout without active reservations
    await expect(
      connA.$transaction((tx) =>
        checkoutServiceA.lockOpenCheckoutForOrder(
          tx as unknown as Prisma.TransactionClient,
          seed.storeId,
          checkout.id,
        ),
      ),
    ).rejects.toMatchObject({
      response: { code: ERROR_CODES.INVALID_RESERVATION_STATE },
    });
  });

  it('runs concurrent expiry sweeps and checkout cancellation without deadlocks', async () => {
    const seed = await seedStoreWithCatalog();

    await cartServiceA.addItem(
      seed.storeSlug,
      seed.user1,
      undefined,
      { variantId: seed.variant1Id, quantity: 2 },
      EMPTY_AUDIT_META,
    );

    const checkout = await checkoutServiceA.createCheckoutSession(
      seed.storeSlug,
      seed.user1,
      undefined,
      'pg-race-cancel-expire',
      { shippingAddress: INLINE_ADDRESS, ttlSeconds: 30 },
      EMPTY_AUDIT_META,
    );

    const past = new Date(Date.now() - 5000);
    await connA.checkoutSession.update({
      where: { id: checkout.id },
      data: { expiresAt: past },
    });
    await connA.stockReservationGroup.update({
      where: { id: checkout.reservationGroup!.groupId },
      data: { expiresAt: past },
    });

    // Race scheduler sweep on connA against cancelCheckoutSession on connB
    const outcomes = await Promise.allSettled([
      schedulerA.runSweep(),
      checkoutServiceB.cancelCheckoutSession(
        seed.storeSlug,
        seed.user1,
        undefined,
        checkout.id,
        EMPTY_AUDIT_META,
      ),
    ]);

    expect(outcomes[0].status).toBe('fulfilled');

    const [cs, group, inv] = await Promise.all([
      connA.checkoutSession.findUniqueOrThrow({ where: { id: checkout.id } }),
      connA.stockReservationGroup.findUniqueOrThrow({
        where: { id: checkout.reservationGroup!.groupId },
      }),
      connA.inventoryItem.findUniqueOrThrow({ where: { id: seed.inv1Id } }),
    ]);

    expect(cs.status).toBe(CheckoutSessionStatus.expired);
    expect(group.status).toBe(StockReservationStatus.expired);
    expect(inv.reserved).toBe(0);
    expect(inv.available).toBe(3);
  });

  it('drains multiple bounded batches of overdue detached checkout sessions in Postgres even with zero reservation groups', async () => {
    const seed = await seedStoreWithCatalog();
    const cartIds: string[] = [];
    const sessionIds: string[] = [];
    const past = new Date(Date.now() - 10_000);

    for (let i = 0; i < 3; i += 1) {
      const cart = await connA.cart.create({ data: { storeId: seed.storeId } });
      cartIds.push(cart.id);
      const cs = await connA.checkoutSession.create({
        data: {
          storeId: seed.storeId,
          cartId: cart.id,
          expiresAt: past,
          status: CheckoutSessionStatus.open,
        },
      });
      sessionIds.push(cs.id);
    }

    const summary = await schedulerA.runSweep();
    expect(summary).toEqual({
      skipped: false,
      batchesProcessed: 2,
      expiredGroupCount: 0,
      expiredDetachedCheckoutCount: 3,
      failed: false,
    });

    const rows = await connA.checkoutSession.findMany({
      where: { id: { in: sessionIds } },
    });
    expect(rows.every((r) => r.status === CheckoutSessionStatus.expired)).toBe(true);
  });
});
