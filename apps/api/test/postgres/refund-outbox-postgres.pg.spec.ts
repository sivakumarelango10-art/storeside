import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  InventoryMovementReason,
  MemberStatus,
  OrderStatus,
  PaymentStatus,
  Prisma,
  ProductStatus,
  RefundStatus,
  StoreRole,
  StoreStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateEnv, ValidatedEnv } from '../../src/config/env.validation';
import { PrismaService } from '../../src/database/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { BackgroundQueueService } from '../../src/modules/background-queue/background-queue.service';
import { LocalQueueProvider } from '../../src/modules/background-queue/local-queue.provider';
import { OutboxReconciliationService } from '../../src/modules/background-queue/outbox-reconciliation.service';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { DemoPaymentGatewayService } from '../../src/modules/payments/demo-payment-gateway.service';
import {
  DEMO_REFUND_OUTBOX_EVENT,
  DemoRefundOutboxPayload,
  RefundProcessorService,
} from '../../src/modules/payments/refund-processor.service';
import { SupabaseService } from '../../src/modules/supabase/supabase.service';
import { assertSafeTestPostgresUrl, createIsolatedPostgresClient } from './pg-test-harness';

const INTEGRATION_URL = assertSafeTestPostgresUrl(
  process.env['INTEGRATION_DATABASE_URL'],
  process.env['RUN_PG_INTEGRATION_TESTS'],
  process.env['DATABASE_URL'],
);

function makePgTestConfig(
  overrides: Record<string, unknown> = {},
): ConfigService<ValidatedEnv, true> {
  const env = validateEnv({
    NODE_ENV: 'test',
    DEMO_PAYMENTS_ENABLED: 'true',
    BACKGROUND_QUEUE_PROVIDER: 'local',
    LOCAL_QUEUE_AUTO_RUN: 'false',
    WORKER_TASK_AUTH_MODE: 'local_dev',
    OUTBOX_RECONCILE_BATCH_SIZE: '25',
    OUTBOX_STALE_DISPATCH_GRACE_MS: '60000',
    ...overrides,
  });
  return {
    get: <K extends keyof ValidatedEnv>(key: K) => env[key],
  } as ConfigService<ValidatedEnv, true>;
}

describe('Module 6: Live PostgreSQL Outbox Locking, Refund Uniqueness & Rollback Integration', () => {
  let connA: ReturnType<typeof createIsolatedPostgresClient>;
  let connB: ReturnType<typeof createIsolatedPostgresClient>;

  let auditA: AuditService;
  let refundProcessorA: RefundProcessorService;
  let refundProcessorB: RefundProcessorService;
  let queueProviderA: LocalQueueProvider;
  let backgroundQueueA: BackgroundQueueService;
  let outboxReconcilerA: OutboxReconciliationService;
  let outboxReconcilerB: OutboxReconciliationService;
  let ordersServiceA: OrdersService;
  let ordersServiceB: OrdersService;

  beforeAll(async () => {
    connA = createIsolatedPostgresClient(INTEGRATION_URL);
    connB = createIsolatedPostgresClient(INTEGRATION_URL);
    await Promise.all([connA.$connect(), connB.$connect()]);

    const prismaA = connA as unknown as PrismaService;
    const prismaB = connB as unknown as PrismaService;
    const config = makePgTestConfig();
    const gateway = new DemoPaymentGatewayService(config);
    const supabaseStub = {
      getPublicProductMediaUrl: (path: string) => path,
    } as unknown as SupabaseService;

    auditA = new AuditService(prismaA);
    const auditB = new AuditService(prismaB);

    refundProcessorA = new RefundProcessorService(prismaA, auditA, gateway, config);
    refundProcessorB = new RefundProcessorService(prismaB, auditB, gateway, config);

    queueProviderA = new LocalQueueProvider(config, refundProcessorA);
    const queueProviderB = new LocalQueueProvider(config, refundProcessorB);

    backgroundQueueA = new BackgroundQueueService(prismaA, queueProviderA);
    const backgroundQueueB = new BackgroundQueueService(prismaB, queueProviderB);

    outboxReconcilerA = new OutboxReconciliationService(
      prismaA,
      config,
      backgroundQueueA,
      refundProcessorA,
    );
    outboxReconcilerB = new OutboxReconciliationService(
      prismaB,
      config,
      backgroundQueueB,
      refundProcessorB,
    );

    ordersServiceA = new OrdersService(
      prismaA,
      auditA,
      supabaseStub,
      gateway,
      config,
      backgroundQueueA,
    );
    ordersServiceB = new OrdersService(
      prismaB,
      auditB,
      supabaseStub,
      gateway,
      config,
      backgroundQueueB,
    );
  });

  const TRUNCATE_SQL = `TRUNCATE TABLE
    public.outbox_events,
    public.webhook_events,
    public.payment_events,
    public.refunds,
    public.payments,
    public.order_status_history,
    public.order_items,
    public.orders,
    public.stock_reservations,
    public.stock_reservation_groups,
    public.inventory_movements,
    public.inventory_items,
    public.checkout_sessions,
    public.carts,
    public.customers,
    public.product_variants,
    public.products,
    public.store_members,
    public.stores,
    public.users,
    public.audit_logs,
    auth.users
  RESTART IDENTITY CASCADE`;

  beforeEach(async () => {
    delete process.env['DEMO_REFUND_DELAY_MS'];
    queueProviderA.clear();
    await connA.$executeRawUnsafe(TRUNCATE_SQL);
  });

  afterAll(async () => {
    delete process.env['DEMO_REFUND_DELAY_MS'];
    if (connA) {
      await connA.$executeRawUnsafe(TRUNCATE_SQL);
    }
    await Promise.all([connA?.$disconnect(), connB?.$disconnect()]);
  });

  async function seedPaidConfirmedOrder(suffix = randomUUID().slice(0, 8)) {
    const ownerId = randomUUID();
    const customerUserId = randomUUID();
    const storeId = randomUUID();
    const productId = randomUUID();
    const variantId = randomUUID();
    const orderId = randomUUID();
    const paymentId = randomUUID();

    await connA.$executeRaw`
      INSERT INTO auth.users (id, email)
      VALUES
        (${ownerId}::uuid, ${`owner-${suffix}@test.local`}),
        (${customerUserId}::uuid, ${`cust-${suffix}@test.local`})
    `;

    await connA.user.createMany({
      data: [
        { id: ownerId, email: `owner-${suffix}@test.local`, fullName: 'Owner' },
        { id: customerUserId, email: `cust-${suffix}@test.local`, fullName: 'Customer' },
      ],
    });

    await connA.store.create({
      data: {
        id: storeId,
        ownerId,
        name: `Store ${suffix}`,
        slug: `store-${suffix}`,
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

    const customer = await connA.customer.create({
      data: {
        storeId,
        userId: customerUserId,
        email: `cust-${suffix}@test.local`,
      },
    });

    await connA.product.create({
      data: {
        id: productId,
        storeId,
        title: `Product ${suffix}`,
        slug: `product-${suffix}`,
        status: ProductStatus.active,
        basePrice: new Prisma.Decimal('1000.00'),
      },
    });

    await connA.productVariant.create({
      data: {
        id: variantId,
        storeId,
        productId,
        title: 'Default',
        sku: `SKU-${suffix}`,
        price: new Prisma.Decimal('1000.00'),
        isDefault: true,
      },
    });

    const inventoryItem = await connA.inventoryItem.create({
      data: {
        storeId,
        variantId,
        onHand: 5,
        reserved: 0,
        trackInventory: true,
      },
    });

    const cartId = randomUUID();
    const sessionId = randomUUID();

    await connA.cart.create({
      data: {
        id: cartId,
        storeId,
        customerId: customer.id,
        currency: 'INR',
      },
    });

    await connA.checkoutSession.create({
      data: {
        id: sessionId,
        storeId,
        cartId,
        userId: customerUserId,
        customerId: customer.id,
        subtotal: new Prisma.Decimal('1000.00'),
        discountTotal: new Prisma.Decimal('0.00'),
        taxTotal: new Prisma.Decimal('50.00'),
        shippingTotal: new Prisma.Decimal('99.00'),
        grandTotal: new Prisma.Decimal('1149.00'),
        currency: 'INR',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });

    await connA.order.create({
      data: {
        id: orderId,
        storeId,
        userId: customerUserId,
        customerId: customer.id,
        checkoutSessionId: sessionId,
        orderNumber: `SS-PG-${suffix}`,
        status: OrderStatus.confirmed,
        paymentStatus: PaymentStatus.paid,
        subtotal: new Prisma.Decimal('1000.00'),
        discountTotal: new Prisma.Decimal('0.00'),
        taxTotal: new Prisma.Decimal('50.00'),
        shippingTotal: new Prisma.Decimal('99.00'),
        grandTotal: new Prisma.Decimal('1149.00'),
        currency: 'INR',
      },
    });

    await connA.orderItem.create({
      data: {
        storeId,
        orderId,
        productId,
        variantId,
        productTitleSnapshot: `Product ${suffix}`,
        variantTitleSnapshot: 'Default',
        skuSnapshot: `SKU-${suffix}`,
        unitPrice: new Prisma.Decimal('1000.00'),
        quantity: 2,
        lineTotal: new Prisma.Decimal('2000.00'),
      },
    });

    await connA.payment.create({
      data: {
        id: paymentId,
        storeId,
        orderId,
        checkoutSessionId: sessionId,
        provider: 'demo',
        providerPaymentId: `demo_pay_${suffix}`,
        idempotencyKey: `pay-key-${suffix}`,
        amount: new Prisma.Decimal('1149.00'),
        currency: 'INR',
        status: PaymentStatus.paid,
      },
    });

    return {
      ownerId,
      customerUserId,
      storeId,
      checkoutSessionId: sessionId,
      variantId,
      inventoryItemId: inventoryItem.id,
      orderId,
      paymentId,
    };
  }

  it('enforces real FOR UPDATE SKIP LOCKED across two Postgres connections without blocking or double-refunding', async () => {
    process.env['DEMO_REFUND_DELAY_MS'] = '0';
    const { customerUserId, orderId } = await seedPaidConfirmedOrder('skip-lock');

    await ordersServiceA.cancelCustomerOrder(customerUserId, orderId, {
      reason: 'Lock contention test',
    });
    const outbox = await connA.outboxEvent.findFirstOrThrow({
      where: { eventType: DEMO_REFUND_OUTBOX_EVENT },
    });

    // Backdate processAfter slightly so event is definitely eligible
    await connA.outboxEvent.update({
      where: { id: outbox.id },
      data: {
        payload: {
          ...(outbox.payload as Record<string, unknown>),
          processAfter: new Date(Date.now() - 1_000).toISOString(),
        },
      },
    });

    let signalLocked!: () => void;
    let releaseLock!: () => void;
    const lockAcquired = new Promise<void>((resolve) => {
      signalLocked = resolve;
    });
    const lockBarrier = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });

    // Connection A holds an explicit PostgreSQL FOR UPDATE row lock on the outbox row
    const holderTx = connA.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM public.outbox_events
        WHERE id = ${outbox.id}::uuid AND processed_at IS NULL
        FOR UPDATE
      `;
      signalLocked();
      await lockBarrier;
    });

    await lockAcquired;

    // Connection B runs both single-event worker and reconciler while A holds the row lock
    const lockedTaskResult = await refundProcessorB.processOutboxEventById(outbox.id, new Date());
    expect(lockedTaskResult.outcome).toBe('locked');

    const lockedReconcileSummary = await outboxReconcilerB.reconcilePendingOutbox(new Date());
    expect(lockedReconcileSummary.skippedInFlightCount).toBe(1);
    expect(lockedReconcileSummary.failedCount).toBe(0);

    // Release Connection A's read-only hold without modifying the outbox row
    releaseLock();
    await holderTx;

    // Now Connection B acquires FOR UPDATE SKIP LOCKED cleanly and completes the refund atomically
    const completedResult = await refundProcessorB.processOutboxEventById(outbox.id, new Date());
    expect(completedResult.outcome).toBe('completed');

    const [finalOrder, finalOutbox] = await Promise.all([
      connA.order.findUniqueOrThrow({ where: { id: orderId } }),
      connA.outboxEvent.findUniqueOrThrow({ where: { id: outbox.id } }),
    ]);
    expect(finalOrder.status).toBe(OrderStatus.refunded);
    expect(finalOrder.paymentStatus).toBe(PaymentStatus.refunded);
    expect(finalOutbox.processedAt).not.toBeNull();

    // Replay returns already_processed cleanly
    const replayResult = await refundProcessorB.processOutboxEventById(outbox.id, new Date());
    expect(replayResult.outcome).toBe('already_processed');
  });

  it('enforces refunds_pending_order_uidx partial unique index and atomic concurrent cancellation claim', async () => {
    process.env['DEMO_REFUND_DELAY_MS'] = '60000';
    const { customerUserId, storeId, checkoutSessionId, inventoryItemId, orderId, paymentId } =
      await seedPaidConfirmedOrder('uniq-refund');

    // Race two separate Postgres connections cancelling the exact same paid order concurrently
    const [resA, resB] = await Promise.allSettled([
      ordersServiceA.cancelCustomerOrder(customerUserId, orderId, { reason: 'Race cancel A' }),
      ordersServiceB.cancelCustomerOrder(customerUserId, orderId, { reason: 'Race cancel B' }),
    ]);

    const fulfilled = [resA, resB].filter((r) => r.status === 'fulfilled');
    const rejected = [resA, resB].filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);

    // Stock restored strictly once (5 + 2 = 7), single refund and single outbox row
    const invAfter = await connA.inventoryItem.findUniqueOrThrow({
      where: { id: inventoryItemId },
    });
    expect(invAfter.onHand).toBe(7);

    const returnMovements = await connA.inventoryMovement.count({
      where: { inventoryItemId, reason: InventoryMovementReason.return },
    });
    expect(returnMovements).toBe(1);

    const activeRefunds = await connA.refund.findMany({ where: { orderId } });
    expect(activeRefunds).toHaveLength(1);
    expect(activeRefunds[0]!.status).toBe(RefundStatus.pending);

    // Direct PostgreSQL check of refunds_pending_order_uidx (and pending payment/session) partial unique constraints
    await expect(
      connA.refund.create({
        data: {
          storeId,
          orderId,
          checkoutSessionId,
          paymentId,
          provider: 'demo',
          idempotencyKey: `direct-pending-dup-${orderId}`,
          amount: new Prisma.Decimal('1149.00'),
          currency: 'INR',
          status: RefundStatus.pending,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rolls back Postgres refund transaction atomically on failure and recovers from queue outage cleanly', async () => {
    process.env['DEMO_REFUND_DELAY_MS'] = '60000';
    const { customerUserId, orderId } = await seedPaidConfirmedOrder('rollback');

    const enqueueSpy = vi
      .spyOn(queueProviderA, 'enqueueDemoRefundTask')
      .mockRejectedValueOnce(new Error('Cloud Tasks unreachable'));

    const cancelled = await ordersServiceA.cancelCustomerOrder(customerUserId, orderId, {
      reason: 'Queue failure + PG rollback test',
    });
    expect(cancelled.status).toBe(OrderStatus.cancelled);

    const outboxAfterFail = await connA.outboxEvent.findFirstOrThrow({
      where: { eventType: DEMO_REFUND_OUTBOX_EVENT },
    });
    const failedPayload = outboxAfterFail.payload as DemoRefundOutboxPayload;
    expect(failedPayload.dispatch?.status).toBe('dispatch_failed');
    expect(failedPayload.dispatch?.lastError).toContain('Cloud Tasks unreachable');

    // Early eligibility check does not complete refund prematurely
    const earlyCheck = await refundProcessorA.processOutboxEventById(
      outboxAfterFail.id,
      new Date(),
    );
    expect(earlyCheck.outcome).toBe('not_due');

    // Within-window reconciliation repairs dispatch via queue without early completion
    enqueueSpy.mockRestore();
    const withinWindowSummary = await outboxReconcilerA.reconcilePendingOutbox(new Date());
    expect(withinWindowSummary.redispatchedCount).toBe(1);
    expect(withinWindowSummary.processedDueCount).toBe(0);

    const afterRedispatch = await connA.outboxEvent.findUniqueOrThrow({
      where: { id: outboxAfterFail.id },
    });
    expect((afterRedispatch.payload as DemoRefundOutboxPayload).dispatch?.status).toBe(
      'dispatched',
    );

    // Simulate a late failure inside the SQL transaction (after tx.refund, tx.payment, tx.order updates)
    const auditSpy = vi
      .spyOn(auditA, 'record')
      .mockRejectedValueOnce(new Error('Simulated PG failure before COMMIT'));

    const futureDue = new Date(Date.now() + 90_000);
    const failedResult = await refundProcessorA.processOutboxEventById(
      outboxAfterFail.id,
      futureDue,
    );
    expect(failedResult.outcome).toBe('failed');
    auditSpy.mockRestore();

    // Real Postgres ROLLBACK preserved all pre-failure states cleanly
    const [rolledBackOrder, rolledBackRefund, rolledBackPayment, rolledBackOutbox] =
      await Promise.all([
        connA.order.findUniqueOrThrow({ where: { id: orderId } }),
        connA.refund.findFirstOrThrow({ where: { orderId } }),
        connA.payment.findFirstOrThrow({ where: { orderId } }),
        connA.outboxEvent.findUniqueOrThrow({ where: { id: outboxAfterFail.id } }),
      ]);

    expect(rolledBackOrder.status).toBe(OrderStatus.cancelled);
    expect(rolledBackOrder.paymentStatus).toBe(PaymentStatus.paid);
    expect(rolledBackRefund.status).toBe(RefundStatus.pending);
    expect(rolledBackPayment.status).toBe(PaymentStatus.paid);
    expect(rolledBackOutbox.processedAt).toBeNull();
    expect(rolledBackOutbox.attempts).toBe(1);
    expect(rolledBackOutbox.lastError).toContain('Simulated PG failure before COMMIT');

    // Subsequent stale reconciliation tick completes refund cleanly in PostgreSQL
    const recoverySummary = await outboxReconcilerB.reconcilePendingOutbox(
      new Date(Date.now() + 180_000),
    );
    expect(recoverySummary.recoveredStaleCount).toBe(1);

    const [finalOrder, finalRefund, finalPayment, finalOutbox] = await Promise.all([
      connA.order.findUniqueOrThrow({ where: { id: orderId } }),
      connA.refund.findFirstOrThrow({ where: { orderId } }),
      connA.payment.findFirstOrThrow({ where: { orderId } }),
      connA.outboxEvent.findUniqueOrThrow({ where: { id: outboxAfterFail.id } }),
    ]);

    expect(finalOrder.status).toBe(OrderStatus.refunded);
    expect(finalOrder.paymentStatus).toBe(PaymentStatus.refunded);
    expect(finalRefund.status).toBe(RefundStatus.succeeded);
    expect(finalPayment.status).toBe(PaymentStatus.refunded);
    expect(finalOutbox.processedAt).not.toBeNull();
  });
});
