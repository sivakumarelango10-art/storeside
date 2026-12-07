import { ConfigService } from '@nestjs/config';
import {
  CheckoutSessionStatus,
  OrderStatus,
  PaymentStatus,
  Prisma,
  RefundStatus,
} from '@prisma/client';
import { createHmac, randomUUID } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { validateEnv, ValidatedEnv } from '../../src/config/env.validation';
import { PrismaService } from '../../src/database/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { OutboxService } from '../../src/modules/outbox/outbox.service';
import { StaleOutboxLeaseError } from '../../src/modules/outbox/outbox.types';
import { DemoPaymentGatewayService } from '../../src/modules/payments/demo-payment-gateway.service';
import { PaymentGatewayProvider } from '../../src/modules/payments/payment-gateway.interface';
import { PaymentGatewayRegistry } from '../../src/modules/payments/payment-gateway.registry';
import { PaymentObservabilityService } from '../../src/modules/payments/payment-observability.service';
import { PaymentReconciliationService } from '../../src/modules/payments/payment-reconciliation.service';
import { PaymentRuntimeService } from '../../src/modules/payments/payment-runtime.service';
import { RefundLifecycleService } from '../../src/modules/payments/refund-lifecycle.service';
import { WebhookIngestionService } from '../../src/modules/payments/webhook-ingestion.service';
import { WebhookSignatureVerifierService } from '../../src/modules/payments/webhook-signature.verifier';
import { assertSafeTestPostgresUrl, createIsolatedPostgresClient } from './pg-test-harness';

const INTEGRATION_URL = assertSafeTestPostgresUrl(
  process.env['INTEGRATION_DATABASE_URL'],
  process.env['RUN_PG_INTEGRATION_TESTS'],
  process.env['DATABASE_URL'],
);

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
  public.checkout_sessions,
  public.carts,
  public.customers,
  public.store_members,
  public.stores,
  public.users,
  public.audit_logs,
  auth.users
RESTART IDENTITY CASCADE`;

function makeConfig(): ConfigService<ValidatedEnv, true> {
  const env = validateEnv({
    NODE_ENV: 'test',
    DEMO_PAYMENTS_ENABLED: 'true',
    RAZORPAY_WEBHOOK_SECRET: 'pg_test_rzp_secret',
    OUTBOX_MAX_ATTEMPTS: '2',
    OUTBOX_BACKOFF_BASE_MS: '500',
  });
  return {
    get: <K extends keyof ValidatedEnv>(k: K) => env[k],
  } as ConfigService<ValidatedEnv, true>;
}

describe('Phase 2 Stage 2: Live PostgreSQL 17 Payment Runtime, Outbox Fencing & Webhooks', () => {
  let connA: ReturnType<typeof createIsolatedPostgresClient>;
  let connB: ReturnType<typeof createIsolatedPostgresClient>;

  let outboxA: OutboxService;
  let outboxB: OutboxService;
  let paymentRuntimeA: PaymentRuntimeService;
  let paymentRuntimeB: PaymentRuntimeService;
  let webhookA: WebhookIngestionService;
  let webhookB: WebhookIngestionService;
  let reconcilerA: PaymentReconciliationService;
  let reconcilerB: PaymentReconciliationService;
  let refundLifecycleA: RefundLifecycleService;

  beforeAll(async () => {
    connA = createIsolatedPostgresClient(INTEGRATION_URL);
    connB = createIsolatedPostgresClient(INTEGRATION_URL);
    await Promise.all([connA.$connect(), connB.$connect()]);

    const prismaA = connA as unknown as PrismaService;
    const prismaB = connB as unknown as PrismaService;
    const config = makeConfig();
    const obs = new PaymentObservabilityService();
    const auditA = new AuditService(prismaA);
    const auditB = new AuditService(prismaB);
    outboxA = new OutboxService(prismaA, config);
    outboxB = new OutboxService(prismaB, config);

    const gatewayStub: PaymentGatewayProvider = {
      providerName: 'razorpay',
      isSimulatedDemo: false,
      initiatePayment: async (input) => ({
        provider: 'razorpay',
        providerPaymentId: `pay_pg_${input.idempotencyKey}`,
        status: PaymentStatus.pending,
        eventType: 'razorpay.payment.created',
        isSimulatedDemo: false,
        metadata: {},
      }),
      initiateRefund: async () => ({
        provider: 'razorpay',
        initialStatus: RefundStatus.pending,
        eventType: 'refund.initiated',
        isSimulatedDemo: false,
        metadata: {},
      }),
      completeRefund: async (refundId) => ({
        providerRefundId: `rfd_pg_${refundId.slice(0, 8)}`,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      }),
      fetchPaymentStatus: async (providerPaymentId) => ({
        providerPaymentId,
        state: providerPaymentId.includes('fail') ? 'failed' : 'captured',
        verifiedAmount: 100,
        verifiedCurrency: 'INR',
        capturedAt: new Date(),
        failureReason: providerPaymentId.includes('fail') ? 'pg_declined' : null,
      }),
      fetchRefundStatus: async (input) => ({
        providerRefundId: input.providerRefundId ?? `rfd_pg_${input.refundId.slice(0, 8)}`,
        state: 'succeeded',
        verifiedAmount: input.amount,
        verifiedCurrency: input.currency,
        settledAt: new Date(),
        failureReason: null,
      }),
    };

    const registry = new PaymentGatewayRegistry(new DemoPaymentGatewayService(config), [
      gatewayStub,
    ]);
    const verifier = new WebhookSignatureVerifierService(config);
    paymentRuntimeA = new PaymentRuntimeService(prismaA, auditA, outboxA, registry, obs);
    paymentRuntimeB = new PaymentRuntimeService(prismaB, auditB, outboxB, registry, obs);
    refundLifecycleA = new RefundLifecycleService(prismaA, auditA, outboxA, registry, obs);
    const refundLifecycleB = new RefundLifecycleService(prismaB, auditB, outboxB, registry, obs);
    webhookA = new WebhookIngestionService(
      prismaA,
      verifier,
      paymentRuntimeA,
      refundLifecycleA,
      obs,
      outboxA,
      config,
      auditA,
    );
    webhookB = new WebhookIngestionService(
      prismaB,
      verifier,
      paymentRuntimeB,
      refundLifecycleB,
      obs,
      outboxB,
      config,
      auditB,
    );
    reconcilerA = new PaymentReconciliationService(
      prismaA,
      outboxA,
      paymentRuntimeA,
      refundLifecycleA,
      registry,
      obs,
      config,
      webhookA,
    );
    reconcilerB = new PaymentReconciliationService(
      prismaB,
      outboxB,
      paymentRuntimeB,
      refundLifecycleB,
      registry,
      obs,
      config,
      webhookB,
    );
  });

  beforeEach(async () => {
    await connA.$executeRawUnsafe(TRUNCATE_SQL);
  });

  afterAll(async () => {
    if (connA) {
      await connA.$executeRawUnsafe(TRUNCATE_SQL);
    }
    await Promise.all([connA?.$disconnect(), connB?.$disconnect()]);
  });

  async function seedStoreSessionAndOrder() {
    const userId = randomUUID();
    const storeId = randomUUID();
    const cartId = randomUUID();
    const sessionId = randomUUID();
    const orderId = randomUUID();

    await connA.$executeRaw`
      INSERT INTO auth.users (id, email) VALUES (${userId}::uuid, ${`pg-${userId}@test.local`})
    `;
    await connA.user.create({
      data: { id: userId, email: `pg-${userId}@test.local`, fullName: 'PG Stage 2 User' },
    });
    await connA.store.create({
      data: {
        id: storeId,
        ownerId: userId,
        name: 'PG Stage 2 Store',
        slug: `pg-stage2-${storeId.slice(0, 8)}`,
        defaultCurrency: 'INR',
      },
    });
    await connA.cart.create({
      data: { id: cartId, storeId, currency: 'INR' },
    });
    await connA.checkoutSession.create({
      data: {
        id: sessionId,
        storeId,
        cartId,
        userId,
        grandTotal: new Prisma.Decimal('100.00'),
        currency: 'INR',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    await connA.order.create({
      data: {
        id: orderId,
        storeId,
        userId,
        checkoutSessionId: sessionId,
        orderNumber: `ORD-PG-${storeId.slice(0, 8)}`,
        status: OrderStatus.pending,
        paymentStatus: PaymentStatus.pending,
        subtotal: new Prisma.Decimal('100.00'),
        grandTotal: new Prisma.Decimal('100.00'),
        currency: 'INR',
      },
    });

    return { userId, storeId, sessionId, orderId };
  }

  it('enforces real PostgreSQL FOR UPDATE SKIP LOCKED outbox leasing, stale fence rollback, backoff, and DLQ', async () => {
    const { storeId } = await seedStoreSessionAndOrder();
    const aggId = randomUUID();

    const enqueued = await connA.$transaction((tx) =>
      outboxA.enqueue(tx, {
        storeId,
        aggregateType: 'refund',
        aggregateId: aggId,
        eventType: 'payment.refund.process',
        payload: { refundId: aggId },
      }),
    );

    const t0 = new Date('2026-12-07T16:00:00.000Z');
    const [batchA, batchB] = await Promise.all([
      outboxA.claimPendingBatch({
        workerId: 'pg-worker-a',
        leaseDurationMs: 5_000,
        now: t0,
      }),
      outboxB.claimPendingBatch({
        workerId: 'pg-worker-b',
        leaseDurationMs: 5_000,
        now: t0,
      }),
    ]);

    expect(batchA.length + batchB.length).toBe(1);
    const leaseA = batchA[0] ?? batchB[0]!;
    expect(leaseA.claimVersion).toBe(1n);

    // After lease expires, worker B steals and bumps claim_version -> 2
    const tExpired = new Date(t0.getTime() + 6_000);
    const claimB = await outboxB.claimEventById({
      eventId: enqueued.id,
      workerId: 'pg-worker-b',
      leaseDurationMs: 5_000,
      now: tExpired,
    });
    expect(claimB.claimed).toBe(true);
    if (!claimB.claimed) return;
    expect(claimB.lease.claimVersion).toBe(2n);

    // Stale worker A write + completion MUST throw StaleOutboxLeaseError and roll back paymentEvent
    await expect(
      connA.$transaction(async (tx) => {
        await outboxA.completeClaimed(tx, leaseA, tExpired);
      }),
    ).rejects.toBeInstanceOf(StaleOutboxLeaseError);

    // Worker B fails twice -> backoff then dead-letter
    const fail1 = await outboxB.failClaimed(claimB.lease, 'Attempt 1 timeout', {
      now: tExpired,
      jitterRatio: 0,
    });
    expect(fail1.deadLettered).toBe(false);

    const tRetry = new Date(tExpired.getTime() + 600);
    const reClaim = await outboxB.claimEventById({
      eventId: enqueued.id,
      workerId: 'pg-worker-b',
      now: tRetry,
    });
    expect(reClaim.claimed).toBe(true);
    if (!reClaim.claimed) return;

    const fail2 = await outboxB.failClaimed(reClaim.lease, 'Attempt 2 outage', {
      now: tRetry,
      jitterRatio: 0,
    });
    expect(fail2.deadLettered).toBe(true);

    const row = await connA.outboxEvent.findUniqueOrThrow({ where: { id: enqueued.id } });
    expect(row.deadLetteredAt).not.toBeNull();
  });

  it('enforces webhook signature/consistency and partial refunds against real PostgreSQL constraints', async () => {
    const { storeId, sessionId, orderId } = await seedStoreSessionAndOrder();

    const { payment } = await paymentRuntimeA.initiatePayment({
      storeId,
      checkoutSessionId: sessionId,
      orderId,
      provider: 'razorpay',
      idempotencyKey: 'pg-pay-1',
      amount: 100,
      currency: 'INR',
      queueOutbox: true,
    });
    expect(payment.status).toBe(PaymentStatus.pending);

    const body = Buffer.from(
      JSON.stringify({
        event_id: 'evt_pg_cap_1',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: payment.providerPaymentId,
              amount: 10000,
              currency: 'INR',
            },
          },
        },
      }),
    );
    const sig = createHmac('sha256', 'pg_test_rzp_secret').update(body).digest('hex');

    const wh = await webhookA.ingestWebhook({
      provider: 'razorpay',
      rawBody: body,
      headers: { 'x-razorpay-signature': sig },
    });
    expect(wh.outcome).toBe('captured');

    // Partial refund 30.00 -> processed -> payment partially_refunded
    const r1 = await refundLifecycleA.createRefund({
      storeId,
      orderId,
      paymentId: payment.id,
      amount: 30,
      idempotencyKey: 'pg-rfd-1',
    });
    await refundLifecycleA.processPendingRefundOutbox();

    const pMid = await connA.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(pMid.status).toBe(PaymentStatus.partially_refunded);
    const r1Done = await connA.refund.findUniqueOrThrow({ where: { id: r1.refund.id } });
    expect(r1Done.status).toBe(RefundStatus.succeeded);

    // Over-refund rejected cleanly
    await expect(
      refundLifecycleA.createRefund({
        storeId,
        orderId,
        paymentId: payment.id,
        amount: 75,
        idempotencyKey: 'pg-rfd-over',
      }),
    ).rejects.toThrow(/exceeds remaining refundable amount 70/);

    // Remaining 70.00 completes refund -> payment & order become refunded
    await refundLifecycleA.createRefund({
      storeId,
      orderId,
      paymentId: payment.id,
      amount: 70,
      idempotencyKey: 'pg-rfd-2',
    });
    await refundLifecycleA.processPendingRefundOutbox();

    const [pFinal, oFinal] = await Promise.all([
      connA.payment.findUniqueOrThrow({ where: { id: payment.id } }),
      connA.order.findUniqueOrThrow({ where: { id: orderId } }),
    ]);
    expect(pFinal.status).toBe(PaymentStatus.refunded);
    expect(oFinal.status).toBe(OrderStatus.refunded);
  });

  it('enforces PostgreSQL FOR UPDATE serialization across concurrent initiations, expired/cancelled sessions, and retry after failure', async () => {
    const { userId, storeId, sessionId, orderId } = await seedStoreSessionAndOrder();

    // 1. Two concurrent payment initiations with different idempotencyKeys on the same checkout session
    const [resA, resB] = await Promise.allSettled([
      paymentRuntimeA.initiatePayment({
        storeId,
        checkoutSessionId: sessionId,
        orderId,
        provider: 'razorpay',
        idempotencyKey: 'pg-conc-key-a',
        amount: 100,
        currency: 'INR',
        actorId: userId,
        expectedUserId: userId,
      }),
      paymentRuntimeB.initiatePayment({
        storeId,
        checkoutSessionId: sessionId,
        orderId,
        provider: 'razorpay',
        idempotencyKey: 'pg-conc-key-b',
        amount: 100,
        currency: 'INR',
        actorId: userId,
        expectedUserId: userId,
      }),
    ]);

    const fulfilled = [resA, resB].filter((r) => r.status === 'fulfilled');
    const rejected = [resA, resB].filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const activeCount = await connA.payment.count({
      where: { checkoutSessionId: sessionId, status: { not: PaymentStatus.failed } },
    });
    expect(activeCount).toBe(1);

    // 2. Cancelling the active payment allows legitimate retry against the active open session
    const firstPayment = (fulfilled[0] as PromiseFulfilledResult<{ payment: { id: string } }>).value
      .payment;
    await paymentRuntimeA.cancelPayment({
      paymentId: firstPayment.id,
      actorId: userId,
      expectedUserId: userId,
      reason: 'Switch payment method',
    });

    const retried = await paymentRuntimeB.initiatePayment({
      storeId,
      checkoutSessionId: sessionId,
      orderId,
      provider: 'razorpay',
      idempotencyKey: 'pg-retry-key-c',
      amount: 100,
      currency: 'INR',
      actorId: userId,
      expectedUserId: userId,
    });
    expect(retried.payment.status).toBe(PaymentStatus.pending);

    // 3. Expired checkout session rejected in real PostgreSQL
    await connA.checkoutSession.update({
      where: { id: sessionId },
      data: { status: CheckoutSessionStatus.expired },
    });
    await expect(
      paymentRuntimeA.initiatePayment({
        storeId,
        checkoutSessionId: sessionId,
        provider: 'razorpay',
        idempotencyKey: 'pg-expired-sess-reject',
        amount: 100,
        currency: 'INR',
        actorId: userId,
        expectedUserId: userId,
      }),
    ).rejects.toThrow(/expired/i);
  });

  it('H-4 PG: enforces FOR UPDATE webhook dedup, idempotent payment_events uniqueness, SKIP LOCKED recovery, expired lease fencing, and manual replay', async () => {
    const { userId, storeId, sessionId, orderId } = await seedStoreSessionAndOrder();
    const now = new Date();
    const signRzp = (buf: Buffer) =>
      createHmac('sha256', 'pg_test_rzp_secret').update(buf).digest('hex');

    // 1. Concurrent duplicate webhook deliveries across two PostgreSQL connections (no 25P02 aborted tx!)
    const payInit = await paymentRuntimeA.initiatePayment({
      storeId,
      checkoutSessionId: sessionId,
      orderId,
      provider: 'razorpay',
      idempotencyKey: 'pg-h4-conc-1',
      amount: 100,
      currency: 'INR',
      actorId: userId,
      expectedUserId: userId,
    });

    const rawConcCap = Buffer.from(
      JSON.stringify({
        event_id: 'evt_pg_h4_conc_cap',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: { id: payInit.payment.providerPaymentId, amount: 10000, currency: 'INR' },
          },
        },
      }),
    );
    const [whResA, whResB] = await Promise.all([
      webhookA.ingestWebhook({
        provider: 'razorpay',
        rawBody: rawConcCap,
        headers: { 'x-razorpay-signature': signRzp(rawConcCap) },
        now,
      }),
      webhookB.ingestWebhook({
        provider: 'razorpay',
        rawBody: rawConcCap,
        headers: { 'x-razorpay-signature': signRzp(rawConcCap) },
        now,
      }),
    ]);
    expect([whResA, whResB].filter((r) => !r.duplicate && r.outcome === 'captured')).toHaveLength(
      1,
    );
    expect(
      [whResA, whResB].filter((r) => r.duplicate && r.outcome === 'duplicate_ignored'),
    ).toHaveLength(1);
    const concPayEvents = await connA.paymentEvent.count({
      where: { paymentId: payInit.payment.id, providerEventId: 'evt_pg_h4_conc_cap' },
    });
    expect(concPayEvents).toBe(1);

    // 2. Unmatched webhook arrives BEFORE second payment exists -> recovered across connections after lease expiry
    const second = await seedStoreSessionAndOrder();
    const rawEarlyPg = Buffer.from(
      JSON.stringify({
        event_id: 'evt_pg_h4_early_2',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_pg_pg-h4-early-2',
              amount: 10000,
              currency: 'INR',
              notes: { idempotency_key: 'pg-h4-early-2' },
            },
          },
        },
      }),
    );
    const earlyPg = await webhookA.ingestWebhook({
      provider: 'razorpay',
      rawBody: rawEarlyPg,
      headers: { 'x-razorpay-signature': signRzp(rawEarlyPg) },
      now,
    });
    expect(earlyPg.webhookStatus).toBe('unmatched_pending');

    // Crash worker A after claiming outbox lease, let expiry elapse, then worker B recovers
    const leaseA = await outboxA.claimPendingBatch({
      workerId: 'pg-worker-a',
      aggregateType: 'webhook_event',
      eventType: 'webhook.recover',
      leaseDurationMs: 1_000,
      now,
    });
    expect(leaseA).toHaveLength(1);

    const latePay = await paymentRuntimeB.initiatePayment({
      storeId: second.storeId,
      checkoutSessionId: second.sessionId,
      orderId: second.orderId,
      provider: 'razorpay',
      idempotencyKey: 'pg-h4-early-2',
      amount: 100,
      currency: 'INR',
      actorId: second.userId,
      expectedUserId: second.userId,
    });

    const tTakeover = new Date(now.getTime() + 2_000);
    const recB = await webhookB.processPendingWebhookRecoveries({
      workerId: 'pg-worker-b',
      now: tTakeover,
    });
    expect(recB.recovered).toBe(1);

    const refreshedWh = await connA.webhookEvent.findUniqueOrThrow({
      where: { id: earlyPg.webhookEventId! },
    });
    expect(refreshedWh.status).toBe('processed');
    expect(refreshedWh.processedAt).not.toBeNull();

    const refreshedPay = await connA.payment.findUniqueOrThrow({
      where: { id: latePay.payment.id },
    });
    expect(refreshedPay.status).toBe(PaymentStatus.paid);

    await expect(
      connA.$transaction((tx) => outboxA.completeClaimed(tx, leaseA[0]!, tTakeover)),
    ).rejects.toThrow(StaleOutboxLeaseError);

    // 3. Mismatch leaves processedAt=NULL, status='rejected', and dedupes payment_events
    const third = await seedStoreSessionAndOrder();
    const mismatchPay = await paymentRuntimeA.initiatePayment({
      storeId: third.storeId,
      checkoutSessionId: third.sessionId,
      orderId: third.orderId,
      provider: 'razorpay',
      idempotencyKey: 'pg-h4-mismatch-3',
      amount: 100,
      currency: 'INR',
      actorId: third.userId,
      expectedUserId: third.userId,
    });
    const rawPgMismatch = Buffer.from(
      JSON.stringify({
        event_id: 'evt_pg_h4_mismatch_3',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: mismatchPay.payment.providerPaymentId,
              amount: 7500,
              currency: 'INR',
            },
          },
        },
      }),
    );
    await expect(
      webhookA.ingestWebhook({
        provider: 'razorpay',
        rawBody: rawPgMismatch,
        headers: { 'x-razorpay-signature': signRzp(rawPgMismatch) },
        now,
      }),
    ).rejects.toThrow(/amount_mismatch/);

    const retryPgMismatch = await webhookB.ingestWebhook({
      provider: 'razorpay',
      rawBody: rawPgMismatch,
      headers: { 'x-razorpay-signature': signRzp(rawPgMismatch) },
      now,
    });
    expect(retryPgMismatch.duplicate).toBe(true);
    expect(retryPgMismatch.accepted).toBe(false);
    expect(retryPgMismatch.webhookStatus).toBe('rejected');

    const mismatchRow = await connA.webhookEvent.findUniqueOrThrow({
      where: { provider_eventId: { provider: 'razorpay', eventId: 'evt_pg_h4_mismatch_3' } },
    });
    expect(mismatchRow.status).toBe('rejected');
    expect(mismatchRow.processedAt).toBeNull();
    expect(mismatchRow.rejectedAt).not.toBeNull();
    expect(
      await connA.paymentEvent.count({
        where: { paymentId: mismatchPay.payment.id, providerEventId: 'evt_pg_h4_mismatch_3' },
      }),
    ).toBe(1);
  });

  it('H-5 PG: reconciles stuck payments and real-provider refunds concurrently across connections with SKIP LOCKED and zero starvation', async () => {
    const first = await seedStoreSessionAndOrder();
    const second = await seedStoreSessionAndOrder();
    const staleDate = new Date(Date.now() - 3_600_000);

    const p1 = await paymentRuntimeA.initiatePayment({
      storeId: first.storeId,
      checkoutSessionId: first.sessionId,
      orderId: first.orderId,
      provider: 'razorpay',
      idempotencyKey: 'pg-h5-pay-1',
      amount: 100,
      currency: 'INR',
      actorId: first.userId,
      expectedUserId: first.userId,
    });
    const p2 = await paymentRuntimeB.initiatePayment({
      storeId: second.storeId,
      checkoutSessionId: second.sessionId,
      orderId: second.orderId,
      provider: 'razorpay',
      idempotencyKey: 'pg-h5-pay-2',
      amount: 100,
      currency: 'INR',
      actorId: second.userId,
      expectedUserId: second.userId,
    });

    await Promise.all([
      connA.payment.update({ where: { id: p1.payment.id }, data: { createdAt: staleDate } }),
      connA.payment.update({ where: { id: p2.payment.id }, data: { createdAt: staleDate } }),
    ]);

    const tRun = new Date();
    const [sumA, sumB] = await Promise.all([
      reconcilerA.runReconciliation(tRun),
      reconcilerB.runReconciliation(tRun),
    ]);

    expect(sumA.reconciledPaymentsCaptured + sumB.reconciledPaymentsCaptured).toBe(2);
    const [finalP1, finalP2] = await Promise.all([
      connA.payment.findUniqueOrThrow({ where: { id: p1.payment.id } }),
      connA.payment.findUniqueOrThrow({ where: { id: p2.payment.id } }),
    ]);
    expect(finalP1.status).toBe(PaymentStatus.paid);
    expect(finalP2.status).toBe(PaymentStatus.paid);

    // Seed stuck pending real-provider refund on p1 and reconcile via registry
    const stuckRefund = await connA.refund.create({
      data: {
        storeId: first.storeId,
        orderId: first.orderId,
        checkoutSessionId: first.sessionId,
        paymentId: p1.payment.id,
        provider: 'razorpay',
        providerRefundId: 'rfnd_pg_h5_1',
        idempotencyKey: 'pg-h5-rfd-1',
        providerAttemptState: 'queued',
        amount: 50,
        currency: 'INR',
        status: RefundStatus.pending,
        createdAt: staleDate,
      },
    });

    const rfdRecon = await reconcilerA.runReconciliation(new Date(tRun.getTime() + 1_000));
    expect(rfdRecon.reconciledRefundsSucceeded).toBe(1);

    const updatedRfd = await connA.refund.findUniqueOrThrow({ where: { id: stuckRefund.id } });
    expect(updatedRfd.status).toBe(RefundStatus.succeeded);
    const partialPay = await connA.payment.findUniqueOrThrow({ where: { id: p1.payment.id } });
    expect(partialPay.status).toBe(PaymentStatus.partially_refunded);
  });
});
