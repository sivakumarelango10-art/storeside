import { ConfigService } from '@nestjs/config';
import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  InventoryMovementReason,
  OrderStatus,
  PaymentStatus,
  PlatformRole,
  ProductStatus,
  RefundStatus,
  StockReservationStatus,
  StoreStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../../src/common/constants/error-codes';
import { AuthenticatedUser } from '../../src/common/interfaces/authenticated-user.interface';
import { ValidatedEnv } from '../../src/config/env.validation';
import { PrismaService } from '../../src/database/prisma.service';
import { AddressesService } from '../../src/modules/addresses/addresses.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { CartService } from '../../src/modules/cart/cart.service';
import { StorefrontCustomerHelper } from '../../src/modules/cart/storefront-customer.helper';
import { InventoryAdjustmentOperation } from '../../src/modules/inventory/dto/adjust-inventory.dto';
import { InventoryService } from '../../src/modules/inventory/inventory.service';
import { ReservationsService } from '../../src/modules/inventory/reservations.service';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { DemoPaymentGatewayService } from '../../src/modules/payments/demo-payment-gateway.service';
import { RefundProcessorService } from '../../src/modules/payments/refund-processor.service';
import { SupabaseService } from '../../src/modules/supabase/supabase.service';
import { assertSafeTestPostgresUrl, createIsolatedPostgresClient } from './pg-test-harness';

const INTEGRATION_URL = assertSafeTestPostgresUrl(
  process.env['INTEGRATION_DATABASE_URL'],
  process.env['RUN_PG_INTEGRATION_TESTS'],
  process.env['DATABASE_URL'],
);

const EMPTY_AUDIT_META = { ipAddress: null, userAgent: null };

function createSupabaseMediaStub(): SupabaseService {
  return {
    getPublicProductMediaUrl: (storagePath: string) =>
      `https://cdn.example.test/storage/v1/object/public/product-media/${storagePath}`,
  } as unknown as SupabaseService;
}

describe('Phase 4: Live PostgreSQL 17 Persistent Cart, Addresses, Orders & Refunds Integration', () => {
  let connA: ReturnType<typeof createIsolatedPostgresClient>;
  let connB: ReturnType<typeof createIsolatedPostgresClient>;

  let addressesServiceA: AddressesService;
  let addressesServiceB: AddressesService;
  let cartServiceA: CartService;
  let cartServiceB: CartService;
  let inventoryServiceA: InventoryService;
  let reservationsServiceA: ReservationsService;
  let ordersServiceA: OrdersService;
  let ordersServiceB: OrdersService;
  let refundProcessorA: RefundProcessorService;

  beforeAll(async () => {
    connA = createIsolatedPostgresClient(INTEGRATION_URL);
    connB = createIsolatedPostgresClient(INTEGRATION_URL);
    await Promise.all([connA.$connect(), connB.$connect()]);

    const prismaA = connA as unknown as PrismaService;
    const prismaB = connB as unknown as PrismaService;
    const auditA = new AuditService(prismaA);
    const auditB = new AuditService(prismaB);
    const supabaseStub = createSupabaseMediaStub();
    const demoTestConfig = {
      get: (key: string) => {
        if (key === 'NODE_ENV') return 'staging';
        if (key === 'DEMO_PAYMENTS_ENABLED') return true;
        return undefined;
      },
    } as unknown as ConfigService<ValidatedEnv, true>;
    const gateway = new DemoPaymentGatewayService(demoTestConfig);

    const helperA = new StorefrontCustomerHelper(prismaA);
    const helperB = new StorefrontCustomerHelper(prismaB);

    addressesServiceA = new AddressesService(prismaA);
    addressesServiceB = new AddressesService(prismaB);
    cartServiceA = new CartService(prismaA, supabaseStub, helperA);
    cartServiceB = new CartService(prismaB, supabaseStub, helperB);
    inventoryServiceA = new InventoryService(prismaA, auditA);
    reservationsServiceA = new ReservationsService(prismaA, auditA);
    ordersServiceA = new OrdersService(prismaA, auditA, supabaseStub, gateway, demoTestConfig);
    ordersServiceB = new OrdersService(prismaB, auditB, supabaseStub, gateway, demoTestConfig);
    refundProcessorA = new RefundProcessorService(prismaA, auditA, gateway);
  });

  beforeEach(async () => {
    await connA.$executeRawUnsafe(
      `TRUNCATE TABLE
        public.outbox_events,
        public.payment_events,
        public.refunds,
        public.payments,
        public.shipment_events,
        public.shipments,
        public.order_addresses,
        public.order_items,
        public.order_status_history,
        public.orders,
        public.user_addresses,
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
    await Promise.all([connA?.$disconnect(), connB?.$disconnect()]);
  });

  async function seedCatalog(initialOnHand = 5) {
    const ownerId = randomUUID();
    const customer1Id = randomUUID();
    const customer2Id = randomUUID();
    const store1Id = randomUUID();
    const store2Id = randomUUID();
    const product1Id = randomUUID();
    const product2Id = randomUUID();
    const variant1Id = randomUUID();
    const variant2Id = randomUUID();

    await connA.$executeRaw`
      INSERT INTO auth.users (id, email)
      VALUES
        (${ownerId}::uuid, ${`owner-${ownerId}@example.com`}),
        (${customer1Id}::uuid, ${`c1-${customer1Id}@example.com`}),
        (${customer2Id}::uuid, ${`c2-${customer2Id}@example.com`})
    `;

    await connA.user.createMany({
      data: [
        { id: ownerId, email: `owner-${ownerId}@example.com`, platformRole: PlatformRole.user },
        {
          id: customer1Id,
          email: `c1-${customer1Id}@example.com`,
          fullName: 'Customer One',
          platformRole: PlatformRole.user,
        },
        {
          id: customer2Id,
          email: `c2-${customer2Id}@example.com`,
          fullName: 'Customer Two',
          platformRole: PlatformRole.user,
        },
      ],
    });

    await connA.store.createMany({
      data: [
        {
          id: store1Id,
          ownerId,
          name: 'Phase4 Store One',
          slug: `p4-s1-${store1Id.slice(0, 8)}`,
          status: StoreStatus.active,
          defaultCurrency: 'INR',
        },
        {
          id: store2Id,
          ownerId,
          name: 'Phase4 Store Two',
          slug: `p4-s2-${store2Id.slice(0, 8)}`,
          status: StoreStatus.active,
          defaultCurrency: 'INR',
        },
      ],
    });

    await connA.product.createMany({
      data: [
        {
          id: product1Id,
          storeId: store1Id,
          title: 'Handcrafted Linen Throw',
          slug: `throw-${product1Id.slice(0, 8)}`,
          status: ProductStatus.active,
          basePrice: 1200,
          currency: 'INR',
          metadata: {},
        },
        {
          id: product2Id,
          storeId: store2Id,
          title: 'Stoneware Cup Set',
          slug: `cups-${product2Id.slice(0, 8)}`,
          status: ProductStatus.active,
          basePrice: 800,
          currency: 'INR',
          metadata: {},
        },
      ],
    });

    await connA.productVariant.createMany({
      data: [
        {
          id: variant1Id,
          storeId: store1Id,
          productId: product1Id,
          title: 'Standard',
          sku: `P4-SKU1-${variant1Id.slice(0, 6)}`,
          price: 1200,
          isDefault: true,
          isActive: true,
        },
        {
          id: variant2Id,
          storeId: store2Id,
          productId: product2Id,
          title: 'Pair',
          sku: `P4-SKU2-${variant2Id.slice(0, 6)}`,
          price: 800,
          isDefault: true,
          isActive: true,
        },
      ],
    });

    const inv1 = await inventoryServiceA.initializeVariantInventory(
      ownerId,
      store1Id,
      variant1Id,
      { onHand: initialOnHand, lowStockThreshold: 2, trackInventory: true },
      EMPTY_AUDIT_META,
    );

    const inv2 = await inventoryServiceA.initializeVariantInventory(
      ownerId,
      store2Id,
      variant2Id,
      { onHand: 4, lowStockThreshold: 1, trackInventory: true },
      EMPTY_AUDIT_META,
    );

    const user1: AuthenticatedUser = {
      id: customer1Id,
      email: `c1-${customer1Id}@example.com`,
      fullName: 'Customer One',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    };
    const user2: AuthenticatedUser = {
      id: customer2Id,
      email: `c2-${customer2Id}@example.com`,
      fullName: 'Customer Two',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    };

    return {
      ownerId,
      store1Id,
      store2Id,
      variant1Id,
      variant2Id,
      inv1Id: inv1.id,
      inv2Id: inv2.id,
      user1,
      user2,
    };
  }

  it('provisions persistent multi-store cart safely under concurrent adds and caps merged guest quantities against available stock', async () => {
    const seed = await seedCatalog(3);

    // Simultaneous first-time cart adds across two stores for the same customer must not hit P2002
    const [r1, r2] = await Promise.all([
      cartServiceA.addItem(seed.user1, { variantId: seed.variant1Id, quantity: 1 }),
      cartServiceB.addItem(seed.user1, { variantId: seed.variant2Id, quantity: 1 }),
    ]);
    expect(r1.totalQuantity).toBeGreaterThanOrEqual(1);
    expect(r2.totalQuantity).toBeGreaterThanOrEqual(1);

    // Merge guest items exceeding stock (variant1 onHand=3, already 1 in cart -> +5 requests 6, capped to 3)
    const merged = await cartServiceA.mergeGuestCart(seed.user1, {
      items: [{ variantId: seed.variant1Id, quantity: 5 }],
    });

    expect(merged.stores).toHaveLength(2);
    const v1Line = merged.items.find((i) => i.variantId === seed.variant1Id);
    expect(v1Line?.quantity).toBe(3);
    expect(merged.warnings.some((w) => w.code === ERROR_CODES.INSUFFICIENT_STOCK)).toBe(true);
  });

  it('enforces user_addresses_default_uidx and strict userId ownership across CRUD and default switching', async () => {
    const seed = await seedCatalog();

    const first = await addressesServiceA.createAddress(seed.user1.id, {
      label: 'Home',
      recipientName: 'Customer One',
      phone: '+91 9876543210',
      line1: '10 Residency Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560025',
      countryCode: 'IN',
    });
    expect(first.isDefault).toBe(true);

    const second = await addressesServiceA.createAddress(seed.user1.id, {
      label: 'Studio',
      recipientName: 'Customer One',
      line1: '44 Lavelle Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
      countryCode: 'IN',
      isDefault: true,
    });
    expect(second.isDefault).toBe(true);

    const list = await addressesServiceA.listAddresses(seed.user1.id);
    expect(list.filter((a) => a.isDefault)).toHaveLength(1);
    expect(list[0]?.id).toBe(second.id);

    // Cross-user isolation must reject updates, default flips, and deletes
    await expect(
      addressesServiceB.updateAddress(seed.user2.id, second.id, { city: 'Hack' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      addressesServiceB.setDefaultAddress(seed.user2.id, first.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(addressesServiceB.deleteAddress(seed.user2.id, first.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    // Deleting current default promotes fallback address cleanly
    await addressesServiceA.deleteAddress(seed.user1.id, second.id);
    const remaining = await addressesServiceA.listAddresses(seed.user1.id);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.id).toBe(first.id);
    expect(remaining[0]?.isDefault).toBe(true);
  });

  it('serializes racing checkouts across two Postgres connections without overselling and respects active reserved holds', async () => {
    const seed = await seedCatalog(5);

    // Hold 3 units via Module 5/6 reservation so only 2 available remain (onHand=5, reserved=3, available=2)
    await reservationsServiceA.createReservationGroup(
      seed.ownerId,
      seed.store1Id,
      {
        idempotencyKey: 'hold-block-3',
        referenceType: 'test_hold',
        referenceId: randomUUID(),
        ttlSeconds: 900,
        items: [{ inventoryItemId: seed.inv1Id, quantity: 3 }],
      },
      undefined,
      EMPTY_AUDIT_META,
    );

    await cartServiceA.addItem(seed.user1, { variantId: seed.variant1Id, quantity: 2 });
    await cartServiceB.addItem(seed.user2, { variantId: seed.variant1Id, quantity: 2 });

    const addr = {
      recipientName: 'Race Shopper',
      line1: '12 Church Street',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
      countryCode: 'IN',
    };

    const [res1, res2] = await Promise.allSettled([
      ordersServiceA.submitCheckout(
        seed.user1,
        { idempotencyKey: `race-u1-${randomUUID()}`, address: addr },
        EMPTY_AUDIT_META,
      ),
      ordersServiceB.submitCheckout(
        seed.user2,
        { idempotencyKey: `race-u2-${randomUUID()}`, address: addr },
        EMPTY_AUDIT_META,
      ),
    ]);

    const fulfilled = [res1, res2].filter((r) => r.status === 'fulfilled');
    const rejected = [res1, res2].filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const err = (rejected[0] as PromiseRejectedResult).reason as ConflictException;
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.getResponse()).toMatchObject({ code: ERROR_CODES.INSUFFICIENT_STOCK });

    // Confirm inventory trigger invariant: onHand = 3, reserved = 3, available = 0
    const invAfter = await connA.inventoryItem.findUniqueOrThrow({ where: { id: seed.inv1Id } });
    expect(invAfter.onHand).toBe(3);
    expect(invAfter.reserved).toBe(3);
    expect(invAfter.available).toBe(0);

    // Winner replaying exact idempotencyKey returns idempotentReplay = true without second deduction
    const winnerUser = res1.status === 'fulfilled' ? seed.user1 : seed.user2;
    const winnerOrder = (
      fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<OrdersService['submitCheckout']>>>
    ).value;
    const replay = await ordersServiceA.submitCheckout(
      winnerUser,
      {
        idempotencyKey: await connA.order
          .findUniqueOrThrow({ where: { id: winnerOrder.orders[0]!.id } })
          .then((o) => o.checkoutGroupKey!),
        address: addr,
      },
      EMPTY_AUDIT_META,
    );
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.orders).toHaveLength(1);
    expect(replay.orders[0]!.id).toBe(winnerOrder.orders[0]!.id);
  });

  it('prevents duplicate refunds under concurrent cancellations, preserves reservation holds, and processes outbox refunds once', async () => {
    const seed = await seedCatalog(5);

    const reservation = await reservationsServiceA.createReservationGroup(
      seed.ownerId,
      seed.store1Id,
      {
        idempotencyKey: 'hold-keep-2',
        referenceType: 'test_hold',
        referenceId: randomUUID(),
        ttlSeconds: 900,
        items: [{ inventoryItemId: seed.inv1Id, quantity: 2 }],
      },
      undefined,
      EMPTY_AUDIT_META,
    );

    await cartServiceA.addItem(seed.user1, { variantId: seed.variant1Id, quantity: 2 });

    const checkout = await ordersServiceA.submitCheckout(
      seed.user1,
      {
        idempotencyKey: `order-cancel-${randomUUID()}`,
        address: {
          recipientName: 'Customer One',
          line1: '18 MG Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
          countryCode: 'IN',
        },
        demoPaymentOutcome: 'successful',
      },
      EMPTY_AUDIT_META,
    );
    const orderId = checkout.orders[0]!.id;

    // Cross-user cancellation / inspection must be blocked
    await expect(ordersServiceB.getCustomerOrder(seed.user2.id, orderId)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    // Concurrent customer + seller cancellation across two Postgres connections: only 1 may succeed
    const [cancelCust, cancelSeller] = await Promise.allSettled([
      ordersServiceA.cancelCustomerOrder(
        seed.user1.id,
        orderId,
        { reason: 'Customer changed mind' },
        EMPTY_AUDIT_META,
      ),
      ordersServiceB.updateStoreOrderStatus(
        seed.store1Id,
        seed.ownerId,
        orderId,
        { status: OrderStatus.cancelled, reason: 'Seller cancel race' },
        EMPTY_AUDIT_META,
      ),
    ]);

    const cancelSuccesses = [cancelCust, cancelSeller].filter((r) => r.status === 'fulfilled');
    const cancelFailures = [cancelCust, cancelSeller].filter((r) => r.status === 'rejected');
    expect(cancelSuccesses).toHaveLength(1);
    expect(cancelFailures).toHaveLength(1);

    // Stock restored (3 -> 5 onHand) while Module 6 reservation hold (2 reserved) remains intact (available = 3)
    const invRestored = await connA.inventoryItem.findUniqueOrThrow({ where: { id: seed.inv1Id } });
    expect(invRestored.onHand).toBe(5);
    expect(invRestored.reserved).toBe(2);
    expect(invRestored.available).toBe(3);

    const activeGroup = await connA.stockReservationGroup.findUniqueOrThrow({
      where: { id: reservation.id },
    });
    expect(activeGroup.status).toBe(StockReservationStatus.active);

    // Exactly 1 refund (pending) + 1 outbox event created (enforced by refunds_active_order_uidx)
    const refunds = await connA.refund.findMany({ where: { orderId } });
    expect(refunds).toHaveLength(1);
    expect(refunds[0]?.status).toBe(RefundStatus.pending);

    const movements = await connA.inventoryMovement.findMany({
      where: { inventoryItemId: seed.inv1Id, reason: InventoryMovementReason.return },
    });
    expect(movements).toHaveLength(1);
    expect(movements[0]?.delta).toBe(2);

    // Process due demo refund via outbox worker and verify idempotency on second pass
    const futureTime = new Date(Date.now() + 60_000);
    const processedFirst = await refundProcessorA.processDueDemoRefunds(futureTime);
    expect(processedFirst).toBe(1);

    const processedSecond = await refundProcessorA.processDueDemoRefunds(futureTime);
    expect(processedSecond).toBe(0);

    const finalOrder = await connA.order.findUniqueOrThrow({ where: { id: orderId } });
    const finalPayment = await connA.payment.findFirstOrThrow({ where: { orderId } });
    const finalRefund = await connA.refund.findFirstOrThrow({ where: { orderId } });
    expect(finalOrder.status).toBe(OrderStatus.refunded);
    expect(finalOrder.paymentStatus).toBe(PaymentStatus.refunded);
    expect(finalPayment.status).toBe(PaymentStatus.refunded);
    expect(finalRefund.status).toBe(RefundStatus.succeeded);

    // Physical inventory adjustments must keep respecting the 2-unit active hold
    await expect(
      inventoryServiceA.adjustInventory(
        seed.ownerId,
        seed.store1Id,
        seed.inv1Id,
        {
          operation: InventoryAdjustmentOperation.decrease,
          quantity: 4,
          reason: InventoryMovementReason.adjustment,
          note: 'Cannot drop below 2 reserved',
        },
        EMPTY_AUDIT_META,
      ),
    ).rejects.toMatchObject({ response: { code: ERROR_CODES.INSUFFICIENT_STOCK } });
  });
});
