import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  CheckoutSessionStatus,
  MemberStatus,
  OrderStatus,
  PaymentStatus,
  Prisma,
  RefundStatus,
  StoreStatus,
} from '@prisma/client';
import { createHash, createHmac, randomUUID } from 'crypto';
import { describe, expect, it, vi } from 'vitest';
import { validateEnv, ValidatedEnv } from '../src/config/env.validation';
import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { OutboxService } from '../src/modules/outbox/outbox.service';
import {
  amountsEqualForCurrency,
  getCurrencyExponent,
  parsePositiveMinorUnitsToMajor,
  sumCurrencyAmounts,
  tryMajorToMinorUnitsBigInt,
} from '../src/modules/payments/currency-money';
import { DemoPaymentGatewayService } from '../src/modules/payments/demo-payment-gateway.service';
import { PaymentGatewayProvider } from '../src/modules/payments/payment-gateway.interface';
import { PaymentGatewayRegistry } from '../src/modules/payments/payment-gateway.registry';
import {
  PaymentObservabilityService,
  sanitizeTelemetryData,
} from '../src/modules/payments/payment-observability.service';
import { PaymentReconciliationService } from '../src/modules/payments/payment-reconciliation.service';
import { PaymentRuntimeService } from '../src/modules/payments/payment-runtime.service';
import {
  PAYMENT_REFUND_OUTBOX_EVENT,
  RefundLifecycleService,
} from '../src/modules/payments/refund-lifecycle.service';
import {
  DEMO_REFUND_OUTBOX_EVENT,
  RefundProcessorService,
} from '../src/modules/payments/refund-processor.service';
import { SupabaseService } from '../src/modules/supabase/supabase.service';
import { WebhookIngestionService } from '../src/modules/payments/webhook-ingestion.service';
import { WebhookSignatureVerifierService } from '../src/modules/payments/webhook-signature.verifier';
import { WebhooksController } from '../src/modules/payments/webhooks.controller';

function makeConfig(overrides: Record<string, string> = {}): ConfigService<ValidatedEnv, true> {
  const env = validateEnv({
    NODE_ENV: 'test',
    DEMO_PAYMENTS_ENABLED: 'true',
    RAZORPAY_WEBHOOK_SECRET: 'test_rzp_wh_secret_123',
    STRIPE_WEBHOOK_SECRET: 'test_whsec_stripe_123',
    OUTBOX_MAX_ATTEMPTS: '2',
    OUTBOX_BACKOFF_BASE_MS: '100',
    ...overrides,
  });
  return {
    get: <K extends keyof ValidatedEnv>(k: K) => env[k],
  } as ConfigService<ValidatedEnv, true>;
}

function createStage2InMemoryPrisma() {
  const txStorage = new AsyncLocalStorage<boolean>();
  const state = {
    isInCurrentTx: () => txStorage.getStore() === true,
    storeMembers: new Map<string, Record<string, unknown>>(),
    stores: new Map<string, Record<string, unknown>>(),
    checkoutSessions: new Map<string, Record<string, unknown>>(),
    orders: new Map<string, Record<string, unknown>>(),
    orderItems: [] as Array<Record<string, unknown>>,
    orderStatusHistory: [] as Array<Record<string, unknown>>,
    payments: new Map<string, Record<string, unknown>>(),
    paymentEvents: [] as Array<Record<string, unknown>>,
    refunds: new Map<string, Record<string, unknown>>(),
    webhookEvents: new Map<string, Record<string, unknown>>(),
    outboxEvents: new Map<string, Record<string, unknown>>(),
    auditLogs: [] as Array<Record<string, unknown>>,
  };

  const matchSimple = (row: Record<string, unknown>, where: Record<string, unknown>): boolean => {
    for (const [k, v] of Object.entries(where)) {
      if (k === 'AND' && Array.isArray(v)) {
        if (!v.every((sub) => matchSimple(row, sub as Record<string, unknown>))) return false;
        continue;
      }
      if (k === 'OR' && Array.isArray(v)) {
        if (!v.some((sub) => matchSimple(row, sub as Record<string, unknown>))) return false;
        continue;
      }
      const actual = row[k];
      if (v === null) {
        if (actual !== null && actual !== undefined) return false;
        continue;
      }
      if (v && typeof v === 'object' && !(v instanceof Date)) {
        const op = v as { not?: unknown; lte?: Date; gt?: Date; in?: unknown[] };
        if ('not' in op && op.not === null && (actual === null || actual === undefined))
          return false;
        if (op.in && !op.in.includes(actual)) return false;
        if (op.lte && (!(actual instanceof Date) || actual.getTime() > op.lte.getTime()))
          return false;
        if (op.gt && (!(actual instanceof Date) || actual.getTime() <= op.gt.getTime()))
          return false;
        continue;
      }
      if (actual !== v) return false;
    }
    return true;
  };

  const hydrateOrder = (order: Record<string, unknown>) => ({
    ...order,
    store: state.stores.get(order['storeId'] as string) ?? {
      id: order['storeId'],
      name: 'Test Store',
      slug: 'test-store',
    },
    items: state.orderItems.filter((item) => item['orderId'] === order['id']),
    addresses: [],
    payments: Array.from(state.payments.values()).filter((p) => p['orderId'] === order['id']),
    refunds: Array.from(state.refunds.values()).filter((r) => r['orderId'] === order['id']),
    shipments: [],
    statusHistory: state.orderStatusHistory.filter((h) => h['orderId'] === order['id']),
  });

  const tx: Record<string, unknown> = {
    storeMember: {
      findUnique: async ({
        where,
      }: {
        where: { storeId_userId?: { storeId: string; userId: string } };
      }) => {
        if (!where.storeId_userId) return null;
        return (
          Array.from(state.storeMembers.values()).find(
            (m) =>
              m['storeId'] === where.storeId_userId!.storeId &&
              m['userId'] === where.storeId_userId!.userId,
          ) ?? null
        );
      },
    },
    checkoutSession: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.checkoutSessions.get(where.id) ?? null,
    },
    order: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.orders.get(where.id) ?? null,
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const match = Array.from(state.orders.values()).find((o) => matchSimple(o, where));
        return match ? hydrateOrder(match) : null;
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) =>
        hydrateOrder(state.orders.get(where.id)!),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = state.orders.get(where.id)!;
        const next = { ...cur, ...data };
        state.orders.set(where.id, next);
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
        for (const [id, o] of state.orders.entries()) {
          if (matchSimple(o, where)) {
            state.orders.set(id, { ...o, ...data });
            count += 1;
          }
        }
        return { count };
      },
    },
    orderStatusHistory: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        state.orderStatusHistory.push(row);
        return row;
      },
    },
    payment: {
      findUnique: async ({ where }: { where: { id?: string; idempotencyKey?: string } }) => {
        const found = where.id
          ? state.payments.get(where.id)
          : where.idempotencyKey
            ? Array.from(state.payments.values()).find(
                (p) => p['idempotencyKey'] === where.idempotencyKey,
              )
            : undefined;
        if (!found) return null;
        return {
          ...found,
          events: state.paymentEvents.filter((e) => e['paymentId'] === found['id']),
          refunds: Array.from(state.refunds.values()).filter((r) => r['paymentId'] === found['id']),
          checkoutSession: found['checkoutSessionId']
            ? (state.checkoutSessions.get(found['checkoutSessionId'] as string) ?? null)
            : null,
          order: found['orderId'] ? (state.orders.get(found['orderId'] as string) ?? null) : null,
        };
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        Array.from(state.payments.values()).find((p) => matchSimple(p, where)) ?? null,
      findMany: async ({
        where = {},
        take,
      }: {
        where?: Record<string, unknown>;
        take?: number;
      }) => {
        const list = Array.from(state.payments.values()).filter((p) => matchSimple(p, where));
        return typeof take === 'number' ? list.slice(0, take) : list;
      },
      count: async ({ where = {} }: { where?: Record<string, unknown> }) =>
        Array.from(state.payments.values()).filter((p) => matchSimple(p, where)).length,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const dup = Array.from(state.payments.values()).find(
          (p) => p['idempotencyKey'] === data['idempotencyKey'],
        );
        if (dup) {
          const e = new Error('Unique payments_idempotency_unique') as Error & { code: string };
          e.code = 'P2002';
          throw e;
        }
        const row = {
          id: randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          verifiedCapturedAmount: null,
          verifiedCaptureSource: null,
          verifiedCapturedAt: null,
          ...data,
        };
        state.payments.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = state.payments.get(where.id)!;
        const next = { ...cur, ...data, updatedAt: new Date() };
        state.payments.set(where.id, next);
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
        for (const [id, p] of state.payments.entries()) {
          if (matchSimple(p, where)) {
            state.payments.set(id, { ...p, ...data, updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },
    paymentEvent: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        state.paymentEvents.find((e) => matchSimple(e, where)) ?? null,
      count: async ({ where = {} }: { where?: Record<string, unknown> }) =>
        state.paymentEvents.filter((e) => matchSimple(e, where)).length,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (data['dedupeKey']) {
          const dup = state.paymentEvents.find(
            (e) =>
              e['paymentId'] === data['paymentId'] &&
              e['eventType'] === data['eventType'] &&
              e['dedupeKey'] === data['dedupeKey'],
          );
          if (dup) {
            const err = new Error('Unique payment_events_dedupe_uidx') as Error & { code: string };
            err.code = 'P2002';
            throw err;
          }
        }
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        state.paymentEvents.push(row);
        return row;
      },
    },
    refund: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const found = state.refunds.get(where.id);
        if (!found) return null;
        return {
          ...found,
          order: found['orderId'] ? (state.orders.get(found['orderId'] as string) ?? null) : null,
        };
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        Array.from(state.refunds.values()).find((r) => matchSimple(r, where)) ?? null,
      findMany: async ({
        where = {},
        take,
      }: {
        where?: Record<string, unknown>;
        take?: number;
      }) => {
        const list = Array.from(state.refunds.values()).filter((r) => matchSimple(r, where));
        return typeof take === 'number' ? list.slice(0, take) : list;
      },
      count: async ({ where = {} }: { where?: Record<string, unknown> }) =>
        Array.from(state.refunds.values()).filter((r) => matchSimple(r, where)).length,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (data['status'] === RefundStatus.pending) {
          const dupPending = Array.from(state.refunds.values()).find(
            (r) => r['paymentId'] === data['paymentId'] && r['status'] === RefundStatus.pending,
          );
          if (dupPending) {
            const e = new Error('Unique refunds_pending_payment_uidx') as Error & { code: string };
            e.code = 'P2002';
            throw e;
          }
        }
        const row = {
          id: randomUUID(),
          completedAt: null,
          failureReason: null,
          providerRefundId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        state.refunds.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = state.refunds.get(where.id)!;
        const next = { ...cur, ...data, updatedAt: new Date() };
        state.refunds.set(where.id, next);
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
        for (const [id, r] of state.refunds.entries()) {
          if (matchSimple(r, where)) {
            state.refunds.set(id, { ...r, ...data });
            count += 1;
          }
        }
        return { count };
      },
    },
    webhookEvent: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; provider_eventId?: { provider: string; eventId: string } };
      }) => {
        if (where.id) {
          return state.webhookEvents.get(where.id) ?? null;
        }
        if (!where.provider_eventId) return null;
        return (
          Array.from(state.webhookEvents.values()).find(
            (w) =>
              w['provider'] === where.provider_eventId!.provider &&
              w['eventId'] === where.provider_eventId!.eventId,
          ) ?? null
        );
      },
      findMany: async ({
        where = {},
        take,
      }: {
        where?: Record<string, unknown>;
        take?: number;
      }) => {
        const list = Array.from(state.webhookEvents.values()).filter((w) => matchSimple(w, where));
        return typeof take === 'number' ? list.slice(0, take) : list;
      },
      count: async ({ where = {} }: { where?: Record<string, unknown> }) =>
        Array.from(state.webhookEvents.values()).filter((w) => matchSimple(w, where)).length,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const dup = Array.from(state.webhookEvents.values()).find(
          (w) => w['provider'] === data['provider'] && w['eventId'] === data['eventId'],
        );
        if (dup) {
          const e = new Error('Unique webhook_events_provider_event_unique') as Error & {
            code: string;
          };
          e.code = 'P2002';
          throw e;
        }
        const row = {
          id: randomUUID(),
          attempts: 0,
          processingOutcome: null,
          lastError: null,
          failureReason: null,
          lastAttemptAt: null,
          nextAttemptAt: null,
          rejectedAt: null,
          deadLetteredAt: null,
          matchedPaymentId: null,
          matchedRefundId: null,
          createdAt: new Date(),
          ...data,
        };
        state.webhookEvents.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = state.webhookEvents.get(where.id)!;
        const next = { ...cur, ...data };
        state.webhookEvents.set(where.id, next);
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
        for (const [id, w] of state.webhookEvents.entries()) {
          if (matchSimple(w, where)) {
            state.webhookEvents.set(id, { ...w, ...data });
            count += 1;
          }
        }
        return { count };
      },
    },
    outboxEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (
          data['aggregateType'] === 'webhook_event' &&
          data['eventType'] === 'webhook.recover' &&
          data['processedAt'] == null &&
          data['deadLetteredAt'] == null
        ) {
          const dupRecover = Array.from(state.outboxEvents.values()).find(
            (o) =>
              o['aggregateType'] === 'webhook_event' &&
              o['aggregateId'] === data['aggregateId'] &&
              o['eventType'] === 'webhook.recover' &&
              o['processedAt'] == null &&
              o['deadLetteredAt'] == null,
          );
          if (dupRecover) {
            const e = new Error('Unique outbox_events_active_webhook_recover_uidx') as Error & {
              code: string;
            };
            e.code = 'P2002';
            throw e;
          }
        }
        const row = {
          id: randomUUID(),
          attempts: 0,
          lastError: null,
          claimedBy: null,
          claimToken: null,
          claimVersion: 0n,
          claimExpiresAt: null,
          nextAttemptAt: null,
          deadLetteredAt: null,
          processedAt: null,
          createdAt: new Date(),
          ...data,
        };
        state.outboxEvents.set(row.id, row);
        return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.outboxEvents.get(where.id) ?? null,
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        Array.from(state.outboxEvents.values()).find((o) => matchSimple(o, where)) ?? null,
      findMany: async ({
        where = {},
        take,
      }: {
        where?: Record<string, unknown>;
        take?: number;
      }) => {
        const list = Array.from(state.outboxEvents.values()).filter((o) => matchSimple(o, where));
        return typeof take === 'number' ? list.slice(0, take) : list;
      },
      count: async ({ where = {} }: { where?: Record<string, unknown> }) =>
        Array.from(state.outboxEvents.values()).filter((o) => matchSimple(o, where)).length,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = state.outboxEvents.get(where.id)!;
        const next = { ...cur, ...data };
        state.outboxEvents.set(where.id, next);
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
        for (const [id, o] of state.outboxEvents.entries()) {
          if (matchSimple(o, where)) {
            state.outboxEvents.set(id, { ...o, ...data });
            count += 1;
          }
        }
        return { count };
      },
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.auditLogs.push({ id: randomUUID(), createdAt: new Date(), ...data });
        return data;
      },
    },
  };

  let txQueue = Promise.resolve();
  const prisma = {
    ...tx,
    isConfigured: () => true,
    $transaction: async <T>(fn: (t: Prisma.TransactionClient) => Promise<T>): Promise<T> => {
      const run = async (): Promise<T> =>
        txStorage.run(true, () => fn(tx as unknown as Prisma.TransactionClient));
      const chained = txQueue.then(run, run);
      txQueue = chained.then(
        () => undefined,
        () => undefined,
      );
      return chained;
    },
  };

  return { prisma: prisma as unknown as PrismaService, state };
}

function buildRuntimeHarness(
  extraGateways: PaymentGatewayProvider[] = [],
  envOverrides: Record<string, string> = {},
) {
  const { prisma, state } = createStage2InMemoryPrisma();
  const config = makeConfig(envOverrides);
  const observability = new PaymentObservabilityService();
  const auditService = new AuditService(prisma);
  const outboxService = new OutboxService(prisma, config);
  const demoGateway = new DemoPaymentGatewayService(config);
  const gatewayRegistry = new PaymentGatewayRegistry(demoGateway, extraGateways);
  const verifier = new WebhookSignatureVerifierService(config);
  const paymentRuntime = new PaymentRuntimeService(
    prisma,
    auditService,
    outboxService,
    gatewayRegistry,
    observability,
  );
  const refundLifecycle = new RefundLifecycleService(
    prisma,
    auditService,
    outboxService,
    gatewayRegistry,
    observability,
  );
  const refundProcessor = new RefundProcessorService(
    prisma,
    auditService,
    demoGateway,
    config,
    outboxService,
    observability,
    gatewayRegistry,
    refundLifecycle,
  );
  const standaloneRefundProcessor = new RefundProcessorService(
    prisma,
    auditService,
    demoGateway,
    config,
    outboxService,
    observability,
  );
  const ordersService = new OrdersService(
    prisma,
    auditService,
    { getPublicProductMediaUrl: (p: string) => p } as unknown as SupabaseService,
    demoGateway,
    config,
    undefined,
    gatewayRegistry,
    refundLifecycle,
  );
  const webhookIngestion = new WebhookIngestionService(
    prisma,
    verifier,
    paymentRuntime,
    refundLifecycle,
    observability,
    outboxService,
    config,
    auditService,
  );
  const reconciliation = new PaymentReconciliationService(
    prisma,
    outboxService,
    paymentRuntime,
    refundLifecycle,
    gatewayRegistry,
    observability,
    config,
    webhookIngestion,
  );

  return {
    state,
    prisma,
    outboxService,
    paymentRuntime,
    refundLifecycle,
    refundProcessor,
    standaloneRefundProcessor,
    ordersService,
    webhookIngestion,
    reconciliation,
    observability,
  };
}

describe('Phase 2 Stage 2: Payment Runtime, Webhooks, Refunds & Reconciliation', () => {
  it('never marks a real non-demo payment captured on initiation and enforces session/currency consistency', async () => {
    const fakeRealGateway: PaymentGatewayProvider = {
      providerName: 'razorpay',
      isSimulatedDemo: false,
      initiatePayment: async () => ({
        provider: 'razorpay',
        providerPaymentId: 'pay_rzp_pending_1',
        // Even if a buggy adapter tries returning paid synchronously, PaymentRuntimeService blocks it
        status: PaymentStatus.paid,
        eventType: 'razorpay.payment.created',
        isSimulatedDemo: false,
        metadata: { gateway: 'razorpay' },
      }),
      initiateRefund: async () => ({
        provider: 'razorpay',
        initialStatus: RefundStatus.pending,
        eventType: 'refund.initiated',
        isSimulatedDemo: false,
        metadata: {},
      }),
      completeRefund: async (refundId) => ({
        providerRefundId: `rfd_${refundId.slice(0, 8)}`,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      }),
    };

    const h = buildRuntimeHarness([fakeRealGateway]);
    const storeId = randomUUID();
    const sessionId = randomUUID();
    h.state.checkoutSessions.set(sessionId, {
      id: sessionId,
      storeId,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(Date.now() + 3_600_000),
      grandTotal: 500,
      currency: 'INR',
      userId: 'user-1',
    });

    await expect(
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: sessionId,
        provider: 'razorpay',
        idempotencyKey: 'idem-bad-curr',
        amount: 500,
        currency: 'USD',
      }),
    ).rejects.toThrow(/does not match checkout session currency/);

    const created = await h.paymentRuntime.initiatePayment({
      storeId,
      checkoutSessionId: sessionId,
      provider: 'razorpay',
      idempotencyKey: 'idem-real-1',
      amount: 500,
      currency: 'INR',
      queueOutbox: true,
    });

    expect(created.idempotentReplay).toBe(false);
    expect(created.payment.status).toBe(PaymentStatus.pending);
    expect(created.payment.verifiedCapturedAmount).toBeNull();
    expect(created.outboxEventId).not.toBeNull();

    // Idempotent replay succeeds cleanly; conflicting parameters throw 409
    const replay = await h.paymentRuntime.initiatePayment({
      storeId,
      checkoutSessionId: sessionId,
      provider: 'razorpay',
      idempotencyKey: 'idem-real-1',
      amount: 500,
      currency: 'INR',
    });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.payment.id).toBe(created.payment.id);

    await expect(
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: sessionId,
        provider: 'razorpay',
        idempotencyKey: 'idem-real-1',
        amount: 450,
        currency: 'INR',
      }),
    ).rejects.toThrow(/already been used/);
  });

  it('verifies Razorpay/Stripe HMAC signatures, handles duplicates/out-of-order, and rejects mismatched captures', async () => {
    const mockGateway: PaymentGatewayProvider = {
      providerName: 'razorpay',
      isSimulatedDemo: false,
      initiatePayment: async () => ({
        provider: 'razorpay',
        providerPaymentId: 'pay_rzp_live_99',
        status: PaymentStatus.pending,
        eventType: 'razorpay.order.created',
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
        providerRefundId: `rfd_${refundId.slice(0, 8)}`,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      }),
    };

    const h = buildRuntimeHarness([mockGateway]);
    const storeId = randomUUID();
    const sessionId = randomUUID();
    const orderId = randomUUID();

    h.state.checkoutSessions.set(sessionId, {
      id: sessionId,
      storeId,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(Date.now() + 3_600_000),
      grandTotal: 100,
      currency: 'INR',
    });
    h.state.orders.set(orderId, {
      id: orderId,
      storeId,
      checkoutSessionId: sessionId,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.pending,
      grandTotal: 100,
      currency: 'INR',
    });

    const { payment } = await h.paymentRuntime.initiatePayment({
      storeId,
      checkoutSessionId: sessionId,
      orderId,
      provider: 'razorpay',
      idempotencyKey: 'idem-wh-1',
      amount: 100,
      currency: 'INR',
    });

    const signRzp = (buf: Buffer) =>
      createHmac('sha256', 'test_rzp_wh_secret_123').update(buf).digest('hex');

    // 1. Invalid Razorpay signature rejected (401)
    const badBody = Buffer.from(
      JSON.stringify({
        event_id: 'evt_bad_1',
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_rzp_live_99', amount: 10000, currency: 'INR' } } },
      }),
    );
    await expect(
      h.webhookIngestion.ingestWebhook({
        provider: 'razorpay',
        rawBody: badBody,
        headers: { 'x-razorpay-signature': 'deadbeef'.repeat(8) },
      }),
    ).rejects.toThrow(/Invalid Razorpay webhook signature/);

    // 2. Capture amount mismatch rejected cleanly & leaves payment pending (verifiedCapturedAmount still null)
    const mismatchBody = Buffer.from(
      JSON.stringify({
        event_id: 'evt_amt_mismatch',
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_rzp_live_99', amount: 9000, currency: 'INR' } } },
      }),
    );
    await expect(
      h.webhookIngestion.ingestWebhook({
        provider: 'razorpay',
        rawBody: mismatchBody,
        headers: { 'x-razorpay-signature': signRzp(mismatchBody) },
      }),
    ).rejects.toThrow(/amount_mismatch/);
    expect(h.state.payments.get(payment.id)?.['verifiedCapturedAmount']).toBeNull();

    // 3. Valid signed capture webhook transitions payment & order
    const captureBody = Buffer.from(
      JSON.stringify({
        event_id: 'evt_cap_ok',
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_rzp_live_99', amount: 10000, currency: 'INR' } } },
      }),
    );
    const capRes = await h.webhookIngestion.ingestWebhook({
      provider: 'razorpay',
      rawBody: captureBody,
      headers: { 'x-razorpay-signature': signRzp(captureBody) },
    });
    expect(capRes.outcome).toBe('captured');
    expect(h.state.payments.get(payment.id)?.['status']).toBe(PaymentStatus.paid);
    expect(h.state.payments.get(payment.id)?.['verifiedCapturedAmount']).toBe(100);
    expect(h.state.orders.get(orderId)?.['status']).toBe(OrderStatus.confirmed);

    // 4. Exact duplicate delivery returns duplicate_ignored idempotently
    const dupRes = await h.webhookIngestion.ingestWebhook({
      provider: 'razorpay',
      rawBody: captureBody,
      headers: { 'x-razorpay-signature': signRzp(captureBody) },
    });
    expect(dupRes.duplicate).toBe(true);
    expect(dupRes.outcome).toBe('duplicate_ignored');

    // 5. Out-of-order failed event after paid never downgrades payment
    const lateFailBody = Buffer.from(
      JSON.stringify({
        event_id: 'evt_late_fail',
        event: 'payment.failed',
        payload: {
          payment: {
            entity: {
              id: 'pay_rzp_live_99',
              amount: 10000,
              currency: 'INR',
              error_description: 'Stale delayed event',
            },
          },
        },
      }),
    );
    const lateFailRes = await h.webhookIngestion.ingestWebhook({
      provider: 'razorpay',
      rawBody: lateFailBody,
      headers: { 'x-razorpay-signature': signRzp(lateFailBody) },
    });
    expect(lateFailRes.outcome).toBe('out_of_order_ignored');
    expect(h.state.payments.get(payment.id)?.['status']).toBe(PaymentStatus.paid);

    // 6. Stripe replay timestamp check rejects stale webhook >300s
    const stripeNow = new Date('2026-12-07T12:00:00.000Z');
    const staleTs = Math.floor(stripeNow.getTime() / 1000) - 600;
    const stripeBody = Buffer.from(
      JSON.stringify({ id: 'evt_st_1', type: 'payment_intent.succeeded', data: { object: {} } }),
    );
    const stripeSig = createHmac('sha256', 'test_whsec_stripe_123')
      .update(`${staleTs}.${stripeBody.toString('utf8')}`)
      .digest('hex');
    await expect(
      h.webhookIngestion.ingestWebhook({
        provider: 'stripe',
        rawBody: stripeBody,
        headers: { 'stripe-signature': `t=${staleTs},v1=${stripeSig}` },
        now: stripeNow,
      }),
    ).rejects.toThrow(/timestamp outside allowed tolerance window/);
  });

  it('supports sequential partial refunds, prevents over-refunds & retries failures through DLQ', async () => {
    let failCompleteOnce = true;
    const stripeAdapter: PaymentGatewayProvider = {
      providerName: 'stripe',
      isSimulatedDemo: false,
      initiatePayment: async () => ({
        provider: 'stripe',
        providerPaymentId: 'pi_refund_1',
        status: PaymentStatus.pending,
        eventType: 'stripe.pi.created',
        isSimulatedDemo: false,
        metadata: {},
      }),
      initiateRefund: async () => ({
        provider: 'stripe',
        initialStatus: RefundStatus.pending,
        eventType: 'refund.initiated',
        isSimulatedDemo: false,
        metadata: {},
      }),
      completeRefund: async (refundId) => {
        if (failCompleteOnce) {
          failCompleteOnce = false;
          throw new Error('Stripe transient 502 error with secret="topsecret123"');
        }
        return {
          providerRefundId: `re_${refundId.slice(0, 8)}`,
          status: RefundStatus.succeeded,
          eventType: 'refund.succeeded',
          metadata: {},
        };
      },
    };

    const h = buildRuntimeHarness([stripeAdapter]);
    const storeId = randomUUID();
    const sessionId = randomUUID();
    const orderId = randomUUID();
    const paymentId = randomUUID();

    h.state.orders.set(orderId, {
      id: orderId,
      storeId,
      checkoutSessionId: sessionId,
      status: OrderStatus.confirmed,
      paymentStatus: PaymentStatus.paid,
      grandTotal: 100,
      currency: 'INR',
    });
    h.state.payments.set(paymentId, {
      id: paymentId,
      storeId,
      orderId,
      checkoutSessionId: sessionId,
      provider: 'stripe',
      providerPaymentId: 'pi_refund_1',
      idempotencyKey: 'pay-rfd-cap',
      amount: 100,
      verifiedCapturedAmount: 100,
      verifiedCaptureSource: 'webhook',
      verifiedCapturedAt: new Date(),
      currency: 'INR',
      status: PaymentStatus.paid,
      createdAt: new Date(),
    });

    // Partial refund 1 (40.00): fails once with retryable error -> schedules backoff -> succeeds on retry
    const r1 = await h.refundLifecycle.createRefund({
      storeId,
      orderId,
      paymentId,
      amount: 40,
      idempotencyKey: 'rfd-part-1',
      reason: 'Partial item return',
    });
    expect(r1.refund.status).toBe(RefundStatus.pending);

    // Concurrent pending duplicate rejected cleanly
    await expect(
      h.refundLifecycle.createRefund({
        storeId,
        orderId,
        paymentId,
        amount: 20,
        idempotencyKey: 'rfd-dup-pend',
      }),
    ).rejects.toThrow(/already pending/);

    const t0 = new Date('2026-12-07T14:00:00.000Z');
    const firstProcess = await h.refundLifecycle.processPendingRefundOutbox({ now: t0 });
    expect(firstProcess.retried).toBe(1);
    expect(h.state.refunds.get(r1.refund.id)?.['providerAttemptState']).toBe('retry_scheduled');

    // Retry after backoff window succeeds -> payment partially_refunded
    const tRetry = new Date(t0.getTime() + 500);
    const secondProcess = await h.refundLifecycle.processPendingRefundOutbox({ now: tRetry });
    expect(secondProcess.completed).toBe(1);
    expect(h.state.refunds.get(r1.refund.id)?.['status']).toBe(RefundStatus.succeeded);
    expect(h.state.payments.get(paymentId)?.['status']).toBe(PaymentStatus.partially_refunded);
    expect(h.state.orders.get(orderId)?.['paymentStatus']).toBe(PaymentStatus.partially_refunded);

    // Attempt over-refund (65 > remaining 60) rejected
    await expect(
      h.refundLifecycle.createRefund({
        storeId,
        orderId,
        paymentId,
        amount: 65,
        idempotencyKey: 'rfd-over',
      }),
    ).rejects.toThrow(/exceeds remaining refundable amount 60/);

    // Partial refund 2 (60.00): exhausts remaining -> payment & order become refunded
    const r2 = await h.refundLifecycle.createRefund({
      storeId,
      orderId,
      paymentId,
      amount: 60,
      idempotencyKey: 'rfd-part-2',
    });
    await h.refundLifecycle.processPendingRefundOutbox({ now: new Date(tRetry.getTime() + 100) });
    expect(h.state.refunds.get(r2.refund.id)?.['status']).toBe(RefundStatus.succeeded);
    expect(h.state.payments.get(paymentId)?.['status']).toBe(PaymentStatus.refunded);
    expect(h.state.orders.get(orderId)?.['status']).toBe(OrderStatus.refunded);
  });

  it('reconciles stuck pending payments via verified gateway polling and redacts sensitive telemetry', async () => {
    const pollingGateway: PaymentGatewayProvider = {
      providerName: 'stripe',
      isSimulatedDemo: false,
      initiatePayment: async () => ({
        provider: 'stripe',
        providerPaymentId: 'pi_stuck_1',
        status: PaymentStatus.pending,
        eventType: 'stripe.created',
        isSimulatedDemo: false,
        metadata: {},
      }),
      initiateRefund: async () => ({
        provider: 'stripe',
        initialStatus: RefundStatus.pending,
        eventType: 'refund.initiated',
        isSimulatedDemo: false,
        metadata: {},
      }),
      completeRefund: async (id) => ({
        providerRefundId: id,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      }),
      fetchPaymentStatus: vi.fn(async (providerPaymentId: string) => ({
        providerPaymentId,
        state: 'captured' as const,
        verifiedAmount: 250,
        verifiedCurrency: 'INR',
        capturedAt: new Date('2026-12-07T15:00:00.000Z'),
        failureReason: null,
      })),
    };

    const h = buildRuntimeHarness([pollingGateway]);
    const storeId = randomUUID();
    const payId = randomUUID();
    h.state.payments.set(payId, {
      id: payId,
      storeId,
      orderId: null,
      checkoutSessionId: randomUUID(),
      provider: 'stripe',
      providerPaymentId: 'pi_stuck_1',
      idempotencyKey: 'pay-stuck-1',
      amount: 250,
      verifiedCapturedAmount: null,
      verifiedCaptureSource: null,
      verifiedCapturedAt: null,
      currency: 'INR',
      status: PaymentStatus.pending,
      createdAt: new Date('2026-12-07T14:00:00.000Z'),
    });

    const summary = await h.reconciliation.runReconciliation(new Date('2026-12-07T15:00:00.000Z'));
    expect(summary.scannedStuckPayments).toBe(1);
    expect(summary.reconciledPaymentsCaptured).toBe(1);
    expect(h.state.payments.get(payId)?.['status']).toBe(PaymentStatus.paid);
    expect(h.state.payments.get(payId)?.['verifiedCaptureSource']).toBe('reconciliation');

    const redacted = sanitizeTelemetryData({
      razorpaySignature: 'hex_sig',
      nested: { accessToken: 'tok_abc', ok: 'visible' },
    }) as Record<string, unknown>;
    expect(redacted['razorpaySignature']).toBe('[REDACTED]');
    expect((redacted['nested'] as Record<string, unknown>)['accessToken']).toBe('[REDACTED]');
    expect((redacted['nested'] as Record<string, unknown>)['ok']).toBe('visible');
  });

  it('blocks payment initiation IDOR across checkout sessions, orders, idempotency keys, and demo mode', async () => {
    const initiateSpy = vi.fn(async (input: { idempotencyKey: string }) => ({
      provider: 'razorpay',
      providerPaymentId: `pay_${input.idempotencyKey}`,
      status: PaymentStatus.pending,
      eventType: 'razorpay.created',
      isSimulatedDemo: false,
      metadata: {},
    }));
    const rzpGateway: PaymentGatewayProvider = {
      providerName: 'razorpay',
      isSimulatedDemo: false,
      initiatePayment: initiateSpy,
      initiateRefund: async () => ({
        provider: 'razorpay',
        initialStatus: RefundStatus.pending,
        eventType: 'refund.initiated',
        isSimulatedDemo: false,
        metadata: {},
      }),
      completeRefund: async (id) => ({
        providerRefundId: id,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      }),
    };

    const h = buildRuntimeHarness([rzpGateway]);
    const storeId = randomUUID();
    const userA = 'user-a';
    const userB = 'user-b';
    const sessionA = randomUUID();
    const sessionA2 = randomUUID();
    const orderA = randomUUID();
    const sessionB = randomUUID();

    h.state.checkoutSessions.set(sessionA, {
      id: sessionA,
      storeId,
      userId: userA,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(Date.now() + 3_600_000),
      grandTotal: 250,
      currency: 'INR',
    });
    h.state.checkoutSessions.set(sessionA2, {
      id: sessionA2,
      storeId,
      userId: userA,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(Date.now() + 3_600_000),
      grandTotal: 250,
      currency: 'INR',
    });
    h.state.orders.set(orderA, {
      id: orderA,
      storeId,
      userId: userA,
      checkoutSessionId: sessionA,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.unpaid,
      grandTotal: 250,
      currency: 'INR',
    });
    h.state.checkoutSessions.set(sessionB, {
      id: sessionB,
      storeId,
      userId: userB,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(Date.now() + 3_600_000),
      grandTotal: 250,
      currency: 'INR',
    });
    h.state.storeMembers.set('mem-merchant', {
      storeId,
      userId: 'merchant-1',
      status: MemberStatus.active,
      store: { status: StoreStatus.active },
    });

    // User B cannot initiate normal or demo payment against User A's checkout session
    await expect(
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: sessionA,
        orderId: orderA,
        provider: 'razorpay',
        idempotencyKey: 'idor-attack-1',
        amount: 250,
        currency: 'INR',
        actorId: userB,
        expectedUserId: userB,
      }),
    ).rejects.toThrow(/Checkout session not found for store/);

    await expect(
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: sessionA,
        provider: 'demo',
        demoOutcome: 'successful',
        idempotencyKey: 'idor-demo-1',
        amount: 999, // Wrong amount must NOT leak session grandTotal to User B
        currency: 'USD', // Wrong currency must NOT leak session currency to User B
        actorId: userB,
        expectedUserId: userB,
      }),
    ).rejects.toThrow(/Checkout session not found for store/);

    // User B cannot use User B's own session with User A's orderId
    await expect(
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: sessionB,
        orderId: orderA,
        provider: 'razorpay',
        idempotencyKey: 'idor-order-2',
        amount: 250,
        currency: 'INR',
        actorId: userB,
        expectedUserId: userB,
      }),
    ).rejects.toThrow(/Order not found for store/);

    expect(initiateSpy).not.toHaveBeenCalled();

    // Owner (User A) initiates payment cleanly and User B cannot replay User A's idempotencyKey
    const createdA = await h.paymentRuntime.initiatePayment({
      storeId,
      checkoutSessionId: sessionA,
      orderId: orderA,
      provider: 'razorpay',
      idempotencyKey: 'owner-rzp-key',
      amount: 250,
      currency: 'INR',
      actorId: userA,
      expectedUserId: userA,
    });
    expect(createdA.payment.status).toBe(PaymentStatus.pending);

    await expect(
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: sessionA,
        orderId: orderA,
        provider: 'razorpay',
        idempotencyKey: 'owner-rzp-key',
        amount: 250,
        currency: 'INR',
        actorId: userB,
        expectedUserId: userB,
      }),
    ).rejects.toThrow(/Checkout session not found for store/);

    // Non-member cannot initiate via expectedStoreMemberUserId, whereas active member succeeds
    await expect(
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: sessionA,
        provider: 'demo',
        demoOutcome: 'successful',
        idempotencyKey: 'non-member-demo',
        amount: 250,
        currency: 'INR',
        actorId: userB,
        expectedStoreMemberUserId: userB,
      }),
    ).rejects.toThrow(/active store permission/i);

    const demoAllowed = await h.paymentRuntime.initiatePayment({
      storeId,
      checkoutSessionId: sessionA2,
      provider: 'demo',
      demoOutcome: 'successful',
      idempotencyKey: 'owner-demo-key',
      amount: 250,
      currency: 'INR',
      actorId: userA,
      expectedUserId: userA,
    });
    expect(demoAllowed.payment.status).toBe(PaymentStatus.paid);
    expect(demoAllowed.payment.verifiedCaptureSource).toBe('demo_simulated');
  });

  it('prevents failed/partial refunds from corrupting payment/order status and routes non-demo cancellations away from demo gateway', async () => {
    let rzpCompleteShouldFail = true;
    const rzpCompleteSpy = vi.fn(async (refundId: string) => {
      if (rzpCompleteShouldFail) {
        return {
          providerRefundId: `rfnd_fail_${refundId.slice(0, 6)}`,
          status: RefundStatus.failed,
          eventType: 'refund.failed',
          metadata: { failureReason: 'Insufficient balance at acquirer' },
        };
      }
      return {
        providerRefundId: `rfnd_ok_${refundId.slice(0, 6)}`,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      };
    });
    const rzpInitRefundSpy = vi.fn(async () => ({
      provider: 'razorpay',
      initialStatus: RefundStatus.pending,
      eventType: 'refund.initiated',
      isSimulatedDemo: false,
      metadata: {},
    }));

    const rzpGateway: PaymentGatewayProvider = {
      providerName: 'razorpay',
      isSimulatedDemo: false,
      initiatePayment: async () => ({
        provider: 'razorpay',
        providerPaymentId: 'pay_rzp_1',
        status: PaymentStatus.pending,
        eventType: 'razorpay.created',
        isSimulatedDemo: false,
        metadata: {},
      }),
      initiateRefund: rzpInitRefundSpy,
      completeRefund: rzpCompleteSpy,
    };

    // Disable DEMO_PAYMENTS_ENABLED to prove real Razorpay order cancellation does NOT touch demo gateway
    const h = buildRuntimeHarness([rzpGateway], { DEMO_PAYMENTS_ENABLED: 'false' });
    const storeId = randomUUID();
    const customerId = randomUUID();
    const sessionId = randomUUID();
    const orderId = randomUUID();
    const paymentId = randomUUID();

    h.state.orders.set(orderId, {
      id: orderId,
      storeId,
      userId: customerId,
      checkoutSessionId: sessionId,
      orderNumber: 'ORD-RZP-1',
      status: OrderStatus.confirmed,
      paymentStatus: PaymentStatus.paid,
      grandTotal: 100,
      currency: 'INR',
      placedAt: new Date(),
    });
    h.state.payments.set(paymentId, {
      id: paymentId,
      storeId,
      orderId,
      checkoutSessionId: sessionId,
      provider: 'razorpay',
      providerPaymentId: 'pay_rzp_1',
      idempotencyKey: 'pay-rzp-order-1',
      amount: 100,
      verifiedCapturedAmount: 100,
      verifiedCaptureSource: 'webhook',
      verifiedCapturedAt: new Date(),
      currency: 'INR',
      status: PaymentStatus.paid,
      createdAt: new Date(),
    });

    // 1. Legacy RefundProcessorService (even if triggered directly) fails cleanly WITHOUT marking Payment/Order refunded
    const failedRefund = await h.prisma.refund.create({
      data: {
        storeId,
        orderId,
        checkoutSessionId: sessionId,
        paymentId,
        provider: 'razorpay',
        idempotencyKey: 'demo-proc-fail-1',
        amount: 100,
        currency: 'INR',
        status: RefundStatus.pending,
      },
    });
    const failEvt = await h.prisma.outboxEvent.create({
      data: {
        storeId,
        aggregateType: 'refund',
        aggregateId: failedRefund.id,
        eventType: DEMO_REFUND_OUTBOX_EVENT,
        payload: { refundId: failedRefund.id, orderId, paymentId, storeId },
      },
    });

    const procFail = await h.refundProcessor.processOutboxEventById(failEvt.id, new Date());
    expect(procFail.outcome).toBe('completed');
    expect(h.state.refunds.get(failedRefund.id)?.['status']).toBe(RefundStatus.failed);
    expect(h.state.payments.get(paymentId)?.['status']).toBe(PaymentStatus.paid);
    expect(h.state.orders.get(orderId)?.['status']).toBe(OrderStatus.confirmed);
    expect(h.state.orders.get(orderId)?.['paymentStatus']).toBe(PaymentStatus.paid);

    // 2. Standalone RefundProcessorService (without Registry/Lifecycle) refuses real provider rather than using DemoPaymentGatewayService
    const orphanRealRefund = await h.prisma.refund.create({
      data: {
        storeId,
        orderId,
        checkoutSessionId: sessionId,
        paymentId,
        provider: 'razorpay',
        idempotencyKey: 'demo-proc-refuse-rzp',
        amount: 40,
        currency: 'INR',
        status: RefundStatus.pending,
      },
    });
    const orphanOutbox = await h.prisma.outboxEvent.create({
      data: {
        storeId,
        aggregateType: 'refund',
        aggregateId: orphanRealRefund.id,
        eventType: DEMO_REFUND_OUTBOX_EVENT,
        payload: { refundId: orphanRealRefund.id, orderId, paymentId, storeId },
      },
    });
    const refuse1 = await h.standaloneRefundProcessor.processOutboxEventById(
      orphanOutbox.id,
      new Date('2026-12-07T16:00:00.000Z'),
    );
    expect(refuse1.outcome).toBe('failed');
    expect(refuse1.errorMessage).toMatch(/refusing to route/i);

    // Second attempt hits OUTBOX_MAX_ATTEMPTS=2 -> DLQ MUST mark refund failed so subsequent refunds are unblocked!
    const refuse2 = await h.standaloneRefundProcessor.processOutboxEventById(
      orphanOutbox.id,
      new Date('2026-12-07T16:00:05.000Z'),
    );
    expect(refuse2.outcome).toBe('failed');
    expect(h.state.outboxEvents.get(orphanOutbox.id)?.['deadLetteredAt']).not.toBeNull();
    expect(h.state.refunds.get(orphanRealRefund.id)?.['status']).toBe(RefundStatus.failed);

    // 3. Partial refund (40 of 100) via RefundProcessorService updates Payment & Order to partially_refunded (NOT refunded)
    rzpCompleteShouldFail = false;
    const partialRefund = await h.prisma.refund.create({
      data: {
        storeId,
        orderId,
        checkoutSessionId: sessionId,
        paymentId,
        provider: 'razorpay',
        idempotencyKey: 'partial-proc-1',
        amount: 40,
        currency: 'INR',
        status: RefundStatus.pending,
      },
    });
    const partialEvt = await h.prisma.outboxEvent.create({
      data: {
        storeId,
        aggregateType: 'refund',
        aggregateId: partialRefund.id,
        eventType: DEMO_REFUND_OUTBOX_EVENT,
        payload: { refundId: partialRefund.id, orderId, paymentId, storeId },
      },
    });
    await h.refundProcessor.processOutboxEventById(
      partialEvt.id,
      new Date('2026-12-07T16:01:00.000Z'),
    );
    expect(h.state.refunds.get(partialRefund.id)?.['status']).toBe(RefundStatus.succeeded);
    expect(h.state.payments.get(paymentId)?.['status']).toBe(PaymentStatus.partially_refunded);
    expect(h.state.orders.get(orderId)?.['paymentStatus']).toBe(PaymentStatus.partially_refunded);
    expect(h.state.orders.get(orderId)?.['status']).toBe(OrderStatus.confirmed);

    // 4. OrdersService.cancelCustomerOrder routes real Razorpay remaining balance (60) via Razorpay adapter & payment.refund.process
    await h.ordersService.cancelCustomerOrder(customerId, orderId, {
      reason: 'Customer cancelled',
    });
    expect(rzpInitRefundSpy).toHaveBeenCalledTimes(1);
    expect(rzpInitRefundSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentId,
        amount: 60,
        currency: 'INR',
      }),
    );

    const queuedCancelOutbox = Array.from(h.state.outboxEvents.values()).find(
      (o) => o['eventType'] === PAYMENT_REFUND_OUTBOX_EVENT && o['processedAt'] === null,
    );
    expect(queuedCancelOutbox).toBeDefined();

    // Concurrent duplicate refund creation is blocked while cancel refund is pending
    await expect(
      Promise.allSettled([
        h.refundLifecycle.createRefund({
          storeId,
          orderId,
          paymentId,
          amount: 10,
          idempotencyKey: 'concurrent-dup-a',
        }),
        h.refundLifecycle.createRefund({
          storeId,
          orderId,
          paymentId,
          amount: 10,
          idempotencyKey: 'concurrent-dup-b',
        }),
      ]).then((results) => {
        if (results.some((r) => r.status === 'fulfilled')) {
          throw new Error(
            'Expected both concurrent duplicate refunds to fail while pending refund exists',
          );
        }
        throw (results[0] as PromiseRejectedResult).reason;
      }),
    ).rejects.toThrow(/already pending/);

    // Settling the remaining 60 completes full refund on both Payment and Order
    const settledCancel = await h.refundLifecycle.processPendingRefundOutbox({
      now: new Date('2026-12-07T16:02:00.000Z'),
    });
    expect(settledCancel.completed).toBe(1);
    expect(h.state.payments.get(paymentId)?.['status']).toBe(PaymentStatus.refunded);
    expect(h.state.orders.get(orderId)?.['status']).toBe(OrderStatus.refunded);
    expect(h.state.orders.get(orderId)?.['paymentStatus']).toBe(PaymentStatus.refunded);

    // Non-demo payment lacking verifiedCapturedAmount cannot be refunded
    const unverifiedPaymentId = randomUUID();
    h.state.payments.set(unverifiedPaymentId, {
      id: unverifiedPaymentId,
      storeId,
      orderId: null,
      checkoutSessionId: sessionId,
      provider: 'razorpay',
      providerPaymentId: 'pay_unverified',
      idempotencyKey: 'pay-unverified-1',
      amount: 100,
      verifiedCapturedAmount: null,
      currency: 'INR',
      status: PaymentStatus.paid,
      createdAt: new Date(),
    });
    await expect(
      h.refundLifecycle.createRefund({
        storeId,
        paymentId: unverifiedPaymentId,
        amount: 50,
        idempotencyKey: 'rfd-unverified-1',
      }),
    ).rejects.toThrow(/Verified captured amount is required/i);

    // Non-demo RefundLifecycleService DLQ failure must also mark Refund.status=failed and unblock subsequent refunds
    let permanentFail = true;
    const toggleFailGateway: PaymentGatewayProvider = {
      providerName: 'stripe',
      isSimulatedDemo: false,
      initiatePayment: async () => ({
        provider: 'stripe',
        providerPaymentId: 'pi_dlq_1',
        status: PaymentStatus.pending,
        eventType: 'stripe.created',
        isSimulatedDemo: false,
        metadata: {},
      }),
      initiateRefund: async () => ({
        provider: 'stripe',
        initialStatus: RefundStatus.pending,
        eventType: 'refund.initiated',
        isSimulatedDemo: false,
        metadata: {},
      }),
      completeRefund: async (id) => {
        if (permanentFail) {
          throw new Error('Stripe 500 gateway down');
        }
        return {
          providerRefundId: `re_dlq_${id.slice(0, 8)}`,
          status: RefundStatus.succeeded,
          eventType: 'refund.succeeded',
          metadata: {},
        };
      },
    };
    const hDlq = buildRuntimeHarness([toggleFailGateway]);
    const dlqStoreId = randomUUID();
    const dlqPayId = randomUUID();
    const dlqOrderId = randomUUID();
    hDlq.state.orders.set(dlqOrderId, {
      id: dlqOrderId,
      storeId: dlqStoreId,
      checkoutSessionId: sessionId,
      status: OrderStatus.confirmed,
      paymentStatus: PaymentStatus.paid,
      grandTotal: 100,
      currency: 'INR',
    });
    hDlq.state.payments.set(dlqPayId, {
      id: dlqPayId,
      storeId: dlqStoreId,
      orderId: dlqOrderId,
      checkoutSessionId: sessionId,
      provider: 'stripe',
      providerPaymentId: 'pi_dlq_1',
      idempotencyKey: 'pay-dlq-unblock',
      amount: 100,
      verifiedCapturedAmount: 100,
      verifiedCaptureSource: 'webhook',
      verifiedCapturedAt: new Date(),
      currency: 'INR',
      status: PaymentStatus.paid,
      createdAt: new Date(),
    });

    const dlqRefund1 = await hDlq.refundLifecycle.createRefund({
      storeId: dlqStoreId,
      orderId: dlqOrderId,
      paymentId: dlqPayId,
      amount: 100,
      idempotencyKey: 'rfd-dlq-fail-1',
    });
    const d0 = new Date('2026-12-07T17:00:00.000Z');
    await hDlq.refundLifecycle.processPendingRefundOutbox({ now: d0 });
    const dlqRes = await hDlq.refundLifecycle.processPendingRefundOutbox({
      now: new Date(d0.getTime() + 500),
    });
    expect(dlqRes.deadLettered).toBe(1);
    expect(hDlq.state.refunds.get(dlqRefund1.refund.id)?.['status']).toBe(RefundStatus.failed);
    expect(hDlq.state.payments.get(dlqPayId)?.['status']).toBe(PaymentStatus.paid);

    // Recovery refund succeeds cleanly because the DLQ'd refund no longer stays pending
    permanentFail = false;
    const dlqRefund2 = await hDlq.refundLifecycle.createRefund({
      storeId: dlqStoreId,
      orderId: dlqOrderId,
      paymentId: dlqPayId,
      amount: 100,
      idempotencyKey: 'rfd-dlq-recover-2',
    });
    await hDlq.refundLifecycle.processPendingRefundOutbox({
      now: new Date(d0.getTime() + 1_000),
    });
    expect(hDlq.state.refunds.get(dlqRefund2.refund.id)?.['status']).toBe(RefundStatus.succeeded);
    expect(hDlq.state.payments.get(dlqPayId)?.['status']).toBe(PaymentStatus.refunded);
    expect(hDlq.state.orders.get(dlqOrderId)?.['status']).toBe(OrderStatus.refunded);
  });

  it('H-1 & H-2: runs all gateway calls outside DB transactions, recovers crash mid-initiation, enforces expiry/cancelled status, blocks concurrent initiation, and permits retry after failure', async () => {
    let simulateCrashAfterProviderPayment = false;
    let simulateTimeoutOnInitiate = false;
    const providerPaymentCalls: string[] = [];
    const providerRefundCalls: string[] = [];
    let txAssertionRef: { isInCurrentTx: () => boolean } | null = null;

    const trackedGateway: PaymentGatewayProvider = {
      providerName: 'stripe',
      isSimulatedDemo: false,
      initiatePayment: async (input) => {
        if (txAssertionRef && txAssertionRef.isInCurrentTx()) {
          throw new Error('Gateway initiatePayment called inside database transaction!');
        }
        providerPaymentCalls.push(input.idempotencyKey);
        if (simulateTimeoutOnInitiate) {
          return new Promise(() => {
            // Deliberately hang until executeGatewayWithTimeout aborts cleanly
          });
        }
        const providerPaymentId = `pi_idem_${input.idempotencyKey}`;
        if (simulateCrashAfterProviderPayment) {
          simulateCrashAfterProviderPayment = false;
          const err = new Error('Process crashed after Stripe created payment intent') as Error & {
            code: string;
          };
          err.code = 'ECONNRESET';
          throw err;
        }
        return {
          provider: 'stripe',
          providerPaymentId,
          status: PaymentStatus.pending,
          eventType: 'stripe.pi.created',
          isSimulatedDemo: false,
          metadata: {},
        };
      },
      initiateRefund: async (input) => {
        if (txAssertionRef && txAssertionRef.isInCurrentTx()) {
          throw new Error('Gateway initiateRefund called inside database transaction!');
        }
        providerRefundCalls.push(input.idempotencyKey ?? input.paymentId);
        if (input.idempotencyKey === 'rfd-crash-init') {
          // Simulate provider success followed by local crash before persisting refund initiation
          if (providerRefundCalls.filter((k) => k === 'rfd-crash-init').length === 1) {
            const crash = new Error('Simulated crash after provider accepted refund') as Error & {
              code: string;
            };
            crash.code = 'ECONNRESET';
            throw crash;
          }
        }
        return {
          provider: 'stripe',
          initialStatus: RefundStatus.pending,
          eventType: 'refund.initiated',
          isSimulatedDemo: false,
          providerRefundId: `re_init_${input.paymentId.slice(0, 6)}`,
          metadata: {},
        };
      },
      completeRefund: async (refundId) => {
        if (txAssertionRef && txAssertionRef.isInCurrentTx()) {
          throw new Error('Gateway completeRefund called inside database transaction!');
        }
        return {
          providerRefundId: `re_done_${refundId.slice(0, 8)}`,
          status: RefundStatus.succeeded,
          eventType: 'refund.succeeded',
          metadata: {},
        };
      },
    };

    const h = buildRuntimeHarness([trackedGateway]);
    txAssertionRef = h.state;
    const storeId = randomUUID();
    const userId = 'h1-h2-user';
    const now = new Date('2026-12-07T18:00:00.000Z');

    // 1. Expired checkout session (both status=expired and open with past expiresAt) rejected at server time
    const expiredStatusSess = randomUUID();
    h.state.checkoutSessions.set(expiredStatusSess, {
      id: expiredStatusSess,
      storeId,
      userId,
      status: CheckoutSessionStatus.expired,
      expiresAt: new Date(now.getTime() + 60_000),
      grandTotal: 120,
      currency: 'INR',
    });
    await expect(
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: expiredStatusSess,
        provider: 'stripe',
        idempotencyKey: 'h2-exp-status',
        amount: 120,
        currency: 'INR',
        actorId: userId,
        expectedUserId: userId,
        now,
      }),
    ).rejects.toThrow(/expired/i);

    const pastExpiresAtSess = randomUUID();
    h.state.checkoutSessions.set(pastExpiresAtSess, {
      id: pastExpiresAtSess,
      storeId,
      userId,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(now.getTime() - 1),
      grandTotal: 120,
      currency: 'INR',
    });
    await expect(
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: pastExpiresAtSess,
        provider: 'stripe',
        idempotencyKey: 'h2-exp-time',
        amount: 120,
        currency: 'INR',
        actorId: userId,
        expectedUserId: userId,
        now,
      }),
    ).rejects.toThrow(/expired/i);

    // 2. Cancelled checkout session rejected
    const cancelledSess = randomUUID();
    h.state.checkoutSessions.set(cancelledSess, {
      id: cancelledSess,
      storeId,
      userId,
      status: CheckoutSessionStatus.cancelled,
      expiresAt: new Date(now.getTime() + 60_000),
      grandTotal: 120,
      currency: 'INR',
    });
    await expect(
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: cancelledSess,
        provider: 'stripe',
        idempotencyKey: 'h2-cancelled-sess',
        amount: 120,
        currency: 'INR',
        actorId: userId,
        expectedUserId: userId,
        now,
      }),
    ).rejects.toThrow(/Cancelled checkout session/i);

    // 3. Valid open session: gateway timeout aborts cleanly outside tx without leaking tx locks
    const validSess = randomUUID();
    const orderId = randomUUID();
    h.state.checkoutSessions.set(validSess, {
      id: validSess,
      storeId,
      userId,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(now.getTime() + 600_000),
      grandTotal: 120,
      currency: 'INR',
    });
    h.state.orders.set(orderId, {
      id: orderId,
      storeId,
      userId,
      checkoutSessionId: validSess,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.unpaid,
      grandTotal: 120,
      currency: 'INR',
    });

    simulateTimeoutOnInitiate = true;
    await expect(
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: validSess,
        orderId,
        provider: 'stripe',
        idempotencyKey: 'h1-crash-key',
        amount: 120,
        currency: 'INR',
        actorId: userId,
        expectedUserId: userId,
        timeoutMs: 25,
        now,
      }),
    ).rejects.toThrow(/timed out/i);
    simulateTimeoutOnInitiate = false;
    expect(h.state.isInCurrentTx()).toBe(false);

    // 4. Phase 1 left durable `unpaid` intent; retrying with SAME idempotencyKey recovers cleanly,
    //    while concurrent request with DIFFERENT idempotencyKey is blocked cleanly!
    const recovered = await h.paymentRuntime.initiatePayment({
      storeId,
      checkoutSessionId: validSess,
      orderId,
      provider: 'stripe',
      idempotencyKey: 'h1-crash-key',
      amount: 120,
      currency: 'INR',
      actorId: userId,
      expectedUserId: userId,
      now,
    });
    expect(recovered.payment.status).toBe(PaymentStatus.pending);
    expect(recovered.payment.providerPaymentId).toBe('pi_idem_h1-crash-key');
    expect(h.state.payments.size).toBe(1);

    // Cancelling the pending payment transitions it to failed -> retry with NEW key succeeds!
    await h.paymentRuntime.cancelPayment({
      paymentId: recovered.payment.id,
      actorId: userId,
      expectedUserId: userId,
      reason: 'Customer switched method',
    });
    expect(h.state.payments.get(recovered.payment.id)?.['status']).toBe(PaymentStatus.failed);

    // Concurrent simultaneous initiations on same session/order with DIFFERENT keys: only 1 succeeds
    const [concA, concB] = await Promise.allSettled([
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: validSess,
        orderId,
        provider: 'stripe',
        idempotencyKey: 'h2-race-key-1',
        amount: 120,
        currency: 'INR',
        actorId: userId,
        expectedUserId: userId,
        now,
      }),
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: validSess,
        orderId,
        provider: 'stripe',
        idempotencyKey: 'h2-race-key-2',
        amount: 120,
        currency: 'INR',
        actorId: userId,
        expectedUserId: userId,
        now,
      }),
    ]);
    const fulfilledRace = [concA, concB].filter((r) => r.status === 'fulfilled');
    const rejectedRace = [concA, concB].filter((r) => r.status === 'rejected');
    expect(
      fulfilledRace,
      rejectedRace.map((r) => String((r as PromiseRejectedResult).reason)).join(' | '),
    ).toHaveLength(1);
    expect(rejectedRace).toHaveLength(1);

    // 5. Two-phase refund crash recovery + worker lease expiry takeover:
    const activePay = (fulfilledRace[0] as PromiseFulfilledResult<{ payment: { id: string } }>)
      .value.payment;
    await h.prisma.$transaction((tx) =>
      h.paymentRuntime.markPaymentCapturedVerifiedInTx(tx, {
        paymentId: activePay.id,
        provider: 'stripe',
        providerPaymentId: 'pi_idem_h2-race-key-1',
        verifiedAmount: 120,
        verifiedCurrency: 'INR',
        captureSource: 'webhook',
        capturedAt: now,
        eventType: 'webhook.payment.captured',
      }),
    );

    await expect(
      h.refundLifecycle.createRefund({
        storeId,
        orderId,
        paymentId: activePay.id,
        amount: 120,
        idempotencyKey: 'rfd-crash-init',
      }),
    ).rejects.toThrow(/Simulated crash/);

    // Durable refund intent (initiating) + outbox item persisted despite Phase 2 crash!
    const crashRefund = Array.from(h.state.refunds.values()).find(
      (r) => r['idempotencyKey'] === 'rfd-crash-init',
    );
    expect(crashRefund?.['status']).toBe(RefundStatus.pending);
    expect(crashRefund?.['providerAttemptState']).toBe('initiating');

    // Simulate Worker A claiming outbox lease, crashing before commit, and Worker B taking over
    const leaseA = await h.outboxService.claimPendingBatch({
      workerId: 'worker-a',
      aggregateType: 'refund',
      eventType: PAYMENT_REFUND_OUTBOX_EVENT,
      leaseDurationMs: 1_000,
      now,
    });
    expect(leaseA).toHaveLength(1);

    // Worker B runs after lease expiry -> completes initiating + refund settlement cleanly!
    const tAfterLease = new Date(now.getTime() + 2_000);
    const workerBRes = await h.refundLifecycle.processPendingRefundOutbox({
      workerId: 'worker-b',
      now: tAfterLease,
    });
    expect(workerBRes.completed).toBe(1);
    expect(h.state.refunds.get(crashRefund!['id'] as string)?.['status']).toBe(
      RefundStatus.succeeded,
    );
    expect(h.state.payments.get(activePay.id)?.['status']).toBe(PaymentStatus.refunded);
    expect(h.state.orders.get(orderId)?.['status']).toBe(OrderStatus.refunded);
    expect(h.state.isInCurrentTx()).toBe(false);
  });

  it('H-3: handles Stripe charge.refunded, partial refunds, refund statuses, and out-of-order monotonicity without duplicate settlement', async () => {
    const stripeAdapter: PaymentGatewayProvider = {
      providerName: 'stripe',
      isSimulatedDemo: false,
      initiatePayment: async () => ({
        provider: 'stripe',
        providerPaymentId: 'pi_h3_1',
        status: PaymentStatus.pending,
        eventType: 'stripe.payment_intent.created',
        isSimulatedDemo: false,
        metadata: {},
      }),
      initiateRefund: async () => ({
        provider: 'stripe',
        initialStatus: RefundStatus.pending,
        eventType: 'refund.initiated',
        isSimulatedDemo: false,
        metadata: {},
      }),
      completeRefund: async (refundId) => ({
        providerRefundId: `re_fallback_${refundId.slice(0, 6)}`,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      }),
    };

    const h = buildRuntimeHarness([stripeAdapter]);
    const now = new Date('2026-12-07T12:00:00Z');
    const storeId = randomUUID();
    const userId = randomUUID();
    const sessionId = randomUUID();
    const orderId = randomUUID();
    const stripeSecret = 'test_whsec_stripe_123';
    const signStripe = (rawBody: Buffer, ts = Math.floor(now.getTime() / 1000)) => {
      const mac = createHmac('sha256', stripeSecret)
        .update(`${ts}.${rawBody.toString('utf8')}`)
        .digest('hex');
      return `t=${ts},v1=${mac}`;
    };

    h.state.stores.set(storeId, { id: storeId, status: StoreStatus.active });
    h.state.checkoutSessions.set(sessionId, {
      id: sessionId,
      storeId,
      userId,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(now.getTime() + 3_600_000),
      grandTotal: 100,
      currency: 'INR',
    });
    h.state.orders.set(orderId, {
      id: orderId,
      storeId,
      userId,
      checkoutSessionId: sessionId,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.pending,
      grandTotal: 100,
      currency: 'INR',
    });

    const initiated = await h.paymentRuntime.initiatePayment({
      storeId,
      checkoutSessionId: sessionId,
      orderId,
      provider: 'stripe',
      idempotencyKey: 'h3-pay-1',
      amount: 100,
      currency: 'INR',
      expectedUserId: userId,
      now,
    });
    const paymentId = initiated.payment.id;

    await h.prisma.$transaction((tx) =>
      h.paymentRuntime.markPaymentCapturedVerifiedInTx(tx, {
        paymentId,
        provider: 'stripe',
        providerPaymentId: 'pi_h3_1',
        verifiedAmount: 100,
        verifiedCurrency: 'INR',
        captureSource: 'webhook',
        capturedAt: now,
        eventType: 'webhook.payment_intent.succeeded',
      }),
    );

    const r1Id = randomUUID();
    const r2Id = randomUUID();
    const r3Id = randomUUID();
    const rCancelId = randomUUID();
    const rFailId = randomUUID();

    h.state.refunds.set(r1Id, {
      id: r1Id,
      storeId,
      orderId,
      checkoutSessionId: sessionId,
      paymentId,
      provider: 'stripe',
      providerRefundId: 're_h3_1',
      idempotencyKey: 'h3-rfd-1',
      providerAttemptState: 'queued',
      amount: 30,
      currency: 'INR',
      reason: 'Partial 1',
      status: RefundStatus.pending,
      createdAt: now,
      updatedAt: now,
    });
    h.state.refunds.set(r2Id, {
      id: r2Id,
      storeId,
      orderId,
      checkoutSessionId: sessionId,
      paymentId,
      provider: 'stripe',
      providerRefundId: 're_h3_2',
      idempotencyKey: 'h3-rfd-2',
      providerAttemptState: 'queued',
      amount: 40,
      currency: 'INR',
      reason: 'Partial 2',
      status: RefundStatus.pending,
      createdAt: now,
      updatedAt: now,
    });

    // 1. refund.updated(pending) does NOT mark refund succeeded
    const rawPending = Buffer.from(
      JSON.stringify({
        id: 'evt_stripe_rfd_pending_1',
        type: 'refund.updated',
        created: Math.floor(now.getTime() / 1000),
        data: {
          object: {
            id: 're_h3_1',
            payment_intent: 'pi_h3_1',
            amount: 3000,
            currency: 'inr',
            status: 'pending',
          },
        },
      }),
    );
    const pendingRes = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: rawPending,
      headers: { 'stripe-signature': signStripe(rawPending) },
      now,
    });
    expect(pendingRes.outcome).toBe('refund_pending');
    expect(h.state.refunds.get(r1Id)?.['status']).toBe(RefundStatus.pending);
    expect(h.state.refunds.get(r1Id)?.['providerAttemptState']).toBe('provider_pending');
    expect(h.state.payments.get(paymentId)?.['status']).toBe(PaymentStatus.paid);

    // 2. Single partial refund via charge.refunded -> settles ONLY 30 INR, payment partially_refunded (NOT full charge amount)
    const rawChargePart1 = Buffer.from(
      JSON.stringify({
        id: 'evt_stripe_ch_rfd_1',
        type: 'charge.refunded',
        created: Math.floor(now.getTime() / 1000),
        data: {
          object: {
            id: 'ch_h3_1',
            payment_intent: 'pi_h3_1',
            amount: 10000,
            amount_refunded: 3000,
            currency: 'inr',
            refunded: false,
            refunds: {
              data: [
                {
                  id: 're_h3_1',
                  amount: 3000,
                  currency: 'inr',
                  status: 'succeeded',
                  created: Math.floor(now.getTime() / 1000),
                },
              ],
            },
          },
        },
      }),
    );
    const part1Res = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: rawChargePart1,
      headers: { 'stripe-signature': signStripe(rawChargePart1) },
      now,
    });
    expect(part1Res.outcome).toBe('refund_succeeded');
    expect(part1Res.refundId).toBe(r1Id);
    expect(h.state.refunds.get(r1Id)?.['status']).toBe(RefundStatus.succeeded);
    expect(h.state.payments.get(paymentId)?.['status']).toBe(PaymentStatus.partially_refunded);
    expect(h.state.orders.get(orderId)?.['status']).toBe(OrderStatus.confirmed);

    // 3. Second partial refund on same charge via charge.refunded containing both [re_h3_1, re_h3_2]
    const rawChargePart2 = Buffer.from(
      JSON.stringify({
        id: 'evt_stripe_ch_rfd_2',
        type: 'charge.refunded',
        created: Math.floor(now.getTime() / 1000) + 10,
        data: {
          object: {
            id: 'ch_h3_1',
            payment_intent: 'pi_h3_1',
            amount: 10000,
            amount_refunded: 7000,
            currency: 'inr',
            refunded: false,
            refunds: {
              data: [
                {
                  id: 're_h3_1',
                  amount: 3000,
                  currency: 'inr',
                  status: 'succeeded',
                  created: Math.floor(now.getTime() / 1000),
                },
                {
                  id: 're_h3_2',
                  amount: 4000,
                  currency: 'inr',
                  status: 'succeeded',
                  created: Math.floor(now.getTime() / 1000) + 10,
                },
              ],
            },
          },
        },
      }),
    );
    const part2Res = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: rawChargePart2,
      headers: { 'stripe-signature': signStripe(rawChargePart2) },
      now,
    });
    expect(part2Res.outcome).toBe('refund_succeeded');
    expect(part2Res.refundId).toBe(r2Id);
    expect(h.state.refunds.get(r2Id)?.['status']).toBe(RefundStatus.succeeded);
    expect(h.state.payments.get(paymentId)?.['status']).toBe(PaymentStatus.partially_refunded);

    // 4. Re-delivery with different event ID -> monotonic guard prevents double settlement
    const rawChargeReplayNewEvt = Buffer.from(
      JSON.stringify({
        id: 'evt_stripe_ch_rfd_2_dup_evt',
        type: 'charge.refunded',
        created: Math.floor(now.getTime() / 1000) + 20,
        data: {
          object: {
            id: 'ch_h3_1',
            payment_intent: 'pi_h3_1',
            amount: 10000,
            amount_refunded: 7000,
            currency: 'inr',
            refunded: false,
            refunds: {
              data: [
                {
                  id: 're_h3_1',
                  amount: 3000,
                  currency: 'inr',
                  status: 'succeeded',
                  created: Math.floor(now.getTime() / 1000),
                },
                {
                  id: 're_h3_2',
                  amount: 4000,
                  currency: 'inr',
                  status: 'succeeded',
                  created: Math.floor(now.getTime() / 1000) + 10,
                },
              ],
            },
          },
        },
      }),
    );
    const replayNewEvtRes = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: rawChargeReplayNewEvt,
      headers: { 'stripe-signature': signStripe(rawChargeReplayNewEvt) },
      now,
    });
    expect(replayNewEvtRes.outcome).toBe('out_of_order_ignored');

    // 5. Out-of-order refund.pending, refund.failed, and payment.failed cannot reverse settled state
    const outOfOrderPending = Buffer.from(
      JSON.stringify({
        id: 'evt_ooo_pending',
        type: 'refund.updated',
        created: Math.floor(now.getTime() / 1000),
        data: {
          object: {
            id: 're_h3_1',
            payment_intent: 'pi_h3_1',
            amount: 3000,
            currency: 'inr',
            status: 'pending',
          },
        },
      }),
    );
    const oooPendRes = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: outOfOrderPending,
      headers: { 'stripe-signature': signStripe(outOfOrderPending) },
      now,
    });
    expect(oooPendRes.outcome).toBe('out_of_order_ignored');
    expect(h.state.refunds.get(r1Id)?.['status']).toBe(RefundStatus.succeeded);

    const outOfOrderFailed = Buffer.from(
      JSON.stringify({
        id: 'evt_ooo_failed',
        type: 'refund.updated',
        created: Math.floor(now.getTime() / 1000),
        data: {
          object: {
            id: 're_h3_2',
            payment_intent: 'pi_h3_1',
            amount: 4000,
            currency: 'inr',
            status: 'failed',
            failure_reason: 'late_error',
          },
        },
      }),
    );
    const oooFailRes = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: outOfOrderFailed,
      headers: { 'stripe-signature': signStripe(outOfOrderFailed) },
      now,
    });
    expect(oooFailRes.outcome).toBe('out_of_order_ignored');
    expect(h.state.refunds.get(r2Id)?.['status']).toBe(RefundStatus.succeeded);

    const outOfOrderPaymentFailed = Buffer.from(
      JSON.stringify({
        id: 'evt_ooo_pay_fail',
        type: 'payment_intent.payment_failed',
        created: Math.floor(now.getTime() / 1000),
        data: {
          object: {
            id: 'pi_h3_1',
            amount: 10000,
            currency: 'inr',
            last_payment_error: { message: 'late failure' },
          },
        },
      }),
    );
    const oooPayRes = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: outOfOrderPaymentFailed,
      headers: { 'stripe-signature': signStripe(outOfOrderPaymentFailed) },
      now,
    });
    expect(oooPayRes.outcome).toBe('out_of_order_ignored');
    expect(h.state.payments.get(paymentId)?.['status']).toBe(PaymentStatus.partially_refunded);

    // 6. refund.cancelled vs refund.failed distinct providerAttemptState handling
    h.state.refunds.set(rCancelId, {
      id: rCancelId,
      storeId,
      orderId,
      checkoutSessionId: sessionId,
      paymentId,
      provider: 'stripe',
      providerRefundId: 're_h3_cancel',
      idempotencyKey: 'h3-rfd-cancel',
      providerAttemptState: 'queued',
      amount: 10,
      currency: 'INR',
      status: RefundStatus.pending,
      createdAt: now,
      updatedAt: now,
    });
    const rawCancelled = Buffer.from(
      JSON.stringify({
        id: 'evt_rfd_canceled',
        type: 'charge.refund.updated',
        created: Math.floor(now.getTime() / 1000) + 30,
        data: {
          object: {
            id: 're_h3_cancel',
            payment_intent: 'pi_h3_1',
            amount: 1000,
            currency: 'inr',
            status: 'canceled',
          },
        },
      }),
    );
    const cancelRes = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: rawCancelled,
      headers: { 'stripe-signature': signStripe(rawCancelled) },
      now,
    });
    expect(cancelRes.outcome).toBe('refund_cancelled');
    expect(h.state.refunds.get(rCancelId)?.['status']).toBe(RefundStatus.failed);
    expect(h.state.refunds.get(rCancelId)?.['providerAttemptState']).toBe('cancelled');

    h.state.refunds.set(rFailId, {
      id: rFailId,
      storeId,
      orderId,
      checkoutSessionId: sessionId,
      paymentId,
      provider: 'stripe',
      providerRefundId: 're_h3_fail',
      idempotencyKey: 'h3-rfd-fail',
      providerAttemptState: 'queued',
      amount: 10,
      currency: 'INR',
      status: RefundStatus.pending,
      createdAt: now,
      updatedAt: now,
    });
    const rawFailed = Buffer.from(
      JSON.stringify({
        id: 'evt_rfd_failed',
        type: 'refund.failed',
        created: Math.floor(now.getTime() / 1000) + 35,
        data: {
          object: {
            id: 're_h3_fail',
            payment_intent: 'pi_h3_1',
            amount: 1000,
            currency: 'inr',
            status: 'failed',
            failure_reason: 'insufficient_funds',
          },
        },
      }),
    );
    const failRes = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: rawFailed,
      headers: { 'stripe-signature': signStripe(rawFailed) },
      now,
    });
    expect(failRes.outcome).toBe('refund_failed');
    expect(h.state.refunds.get(rFailId)?.['status']).toBe(RefundStatus.failed);
    expect(h.state.refunds.get(rFailId)?.['providerAttemptState']).toBe('failed');

    // 7. Minimal charge.refunded without refunds.data[] settles unambiguous remaining pending refund safely
    h.state.refunds.set(r3Id, {
      id: r3Id,
      storeId,
      orderId,
      checkoutSessionId: sessionId,
      paymentId,
      provider: 'stripe',
      providerRefundId: null,
      idempotencyKey: 'h3-rfd-3',
      providerAttemptState: 'queued',
      amount: 30,
      currency: 'INR',
      status: RefundStatus.pending,
      createdAt: now,
      updatedAt: now,
    });
    const rawMinimalChargeRefunded = Buffer.from(
      JSON.stringify({
        id: 'evt_ch_minimal_3',
        type: 'charge.refunded',
        created: Math.floor(now.getTime() / 1000) + 40,
        data: {
          object: {
            id: 'ch_h3_1',
            payment_intent: 'pi_h3_1',
            amount: 10000,
            amount_refunded: 10000,
            currency: 'inr',
            refunded: true,
          },
        },
      }),
    );
    const part3Res = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: rawMinimalChargeRefunded,
      headers: { 'stripe-signature': signStripe(rawMinimalChargeRefunded) },
      now,
    });
    expect(part3Res.outcome).toBe('refund_succeeded');
    expect(part3Res.refundId).toBe(r3Id);
    expect(h.state.refunds.get(r3Id)?.['providerRefundId']).toBeNull();
    expect(h.state.payments.get(paymentId)?.['status']).toBe(PaymentStatus.refunded);
    expect(h.state.orders.get(orderId)?.['status']).toBe(OrderStatus.refunded);
  });

  it('H-3: enforces currency exponent minor-unit conversion for INR, USD, JPY (0-dec), and KWD (3-dec) with zero floating-point drift', async () => {
    expect(getCurrencyExponent('INR')).toBe(2);
    expect(getCurrencyExponent('USD')).toBe(2);
    expect(getCurrencyExponent('JPY')).toBe(0);
    expect(getCurrencyExponent('KWD')).toBe(3);

    expect(parsePositiveMinorUnitsToMajor(10055, 'INR')).toBe(100.55);
    expect(parsePositiveMinorUnitsToMajor(1999, 'USD')).toBe(19.99);
    expect(parsePositiveMinorUnitsToMajor(1500, 'JPY')).toBe(1500);
    expect(parsePositiveMinorUnitsToMajor(10125, 'KWD')).toBe(10.125);
    expect(sumCurrencyAmounts([0.1, 0.2], 'USD')).toBe(0.3);
    expect(amountsEqualForCurrency(0.3, sumCurrencyAmounts([0.1, 0.2], 'USD'), 'USD')).toBe(true);
    expect(tryMajorToMinorUnitsBigInt(10.5, 'JPY')).toBeNull();
    expect(tryMajorToMinorUnitsBigInt(10.125, 'KWD')).toBe(10125n);
    expect(tryMajorToMinorUnitsBigInt(10.125, 'INR')).toBeNull();

    const stripeAdapter: PaymentGatewayProvider = {
      providerName: 'stripe',
      isSimulatedDemo: false,
      initiatePayment: async (req) => ({
        provider: 'stripe',
        providerPaymentId: `pi_${req.currency.toLowerCase()}`,
        status: PaymentStatus.pending,
        eventType: 'stripe.payment_intent.created',
        isSimulatedDemo: false,
        metadata: {},
      }),
      initiateRefund: async () => ({
        provider: 'stripe',
        initialStatus: RefundStatus.pending,
        eventType: 'refund.initiated',
        isSimulatedDemo: false,
        metadata: {},
      }),
      completeRefund: async (refundId) => ({
        providerRefundId: `re_${refundId.slice(0, 6)}`,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      }),
    };

    const h = buildRuntimeHarness([stripeAdapter]);
    const now = new Date('2026-12-07T12:00:00Z');
    const storeId = randomUUID();
    const userId = randomUUID();
    const stripeSecret = 'test_whsec_stripe_123';
    const signStripe = (rawBody: Buffer, ts = Math.floor(now.getTime() / 1000)) => {
      const mac = createHmac('sha256', stripeSecret)
        .update(`${ts}.${rawBody.toString('utf8')}`)
        .digest('hex');
      return `t=${ts},v1=${mac}`;
    };
    h.state.stores.set(storeId, { id: storeId, status: StoreStatus.active });

    // JPY (0 decimals): reject invalid fractional 1500.5 JPY, accept 1500 JPY & capture minor=1500
    const jpySession = randomUUID();
    const jpyOrder = randomUUID();
    h.state.checkoutSessions.set(jpySession, {
      id: jpySession,
      storeId,
      userId,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(now.getTime() + 3_600_000),
      grandTotal: 1500,
      currency: 'JPY',
    });
    h.state.orders.set(jpyOrder, {
      id: jpyOrder,
      storeId,
      userId,
      checkoutSessionId: jpySession,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.pending,
      grandTotal: 1500,
      currency: 'JPY',
    });

    await expect(
      h.paymentRuntime.initiatePayment({
        storeId,
        checkoutSessionId: jpySession,
        orderId: jpyOrder,
        provider: 'stripe',
        idempotencyKey: 'h3-jpy-frac',
        amount: 1500.5,
        currency: 'JPY',
        expectedUserId: userId,
        now,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const jpyPay = await h.paymentRuntime.initiatePayment({
      storeId,
      checkoutSessionId: jpySession,
      orderId: jpyOrder,
      provider: 'stripe',
      idempotencyKey: 'h3-jpy-ok',
      amount: 1500,
      currency: 'JPY',
      expectedUserId: userId,
      now,
    });
    const rawJpyCap = Buffer.from(
      JSON.stringify({
        id: 'evt_jpy_cap',
        type: 'payment_intent.succeeded',
        created: Math.floor(now.getTime() / 1000),
        data: { object: { id: 'pi_jpy', amount_received: 1500, currency: 'jpy' } },
      }),
    );
    const jpyWebhook = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: rawJpyCap,
      headers: { 'stripe-signature': signStripe(rawJpyCap) },
      now,
    });
    expect(jpyWebhook.outcome).toBe('captured');
    expect(h.state.payments.get(jpyPay.payment.id)?.['verifiedCapturedAmount']).toBe(1500);

    // KWD (3 decimals): 10.125 KWD -> minor units 10125; partial refunds 5.062 + 5.063 -> full refunded
    const kwdSession = randomUUID();
    const kwdOrder = randomUUID();
    h.state.checkoutSessions.set(kwdSession, {
      id: kwdSession,
      storeId,
      userId,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(now.getTime() + 3_600_000),
      grandTotal: 10.125,
      currency: 'KWD',
    });
    h.state.orders.set(kwdOrder, {
      id: kwdOrder,
      storeId,
      userId,
      checkoutSessionId: kwdSession,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.pending,
      grandTotal: 10.125,
      currency: 'KWD',
    });
    const kwdPay = await h.paymentRuntime.initiatePayment({
      storeId,
      checkoutSessionId: kwdSession,
      orderId: kwdOrder,
      provider: 'stripe',
      idempotencyKey: 'h3-kwd-ok',
      amount: 10.125,
      currency: 'KWD',
      expectedUserId: userId,
      now,
    });
    const rawKwdCap = Buffer.from(
      JSON.stringify({
        id: 'evt_kwd_cap',
        type: 'payment_intent.succeeded',
        created: Math.floor(now.getTime() / 1000),
        data: { object: { id: 'pi_kwd', amount_received: 10125, currency: 'kwd' } },
      }),
    );
    const kwdWebhook = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: rawKwdCap,
      headers: { 'stripe-signature': signStripe(rawKwdCap) },
      now,
    });
    expect(kwdWebhook.outcome).toBe('captured');
    expect(h.state.payments.get(kwdPay.payment.id)?.['verifiedCapturedAmount']).toBe(10.125);

    const kwdR1 = await h.refundLifecycle.createRefund({
      storeId,
      orderId: kwdOrder,
      paymentId: kwdPay.payment.id,
      amount: 5.062,
      currency: 'KWD',
      idempotencyKey: 'h3-kwd-rfd-1',
    });
    expect(kwdR1.refund.status).toBe(RefundStatus.pending);
    await h.refundLifecycle.processPendingRefundOutbox({ workerId: 'w-kwd-1', now });
    expect(h.state.payments.get(kwdPay.payment.id)?.['status']).toBe(
      PaymentStatus.partially_refunded,
    );

    await expect(
      h.refundLifecycle.createRefund({
        storeId,
        orderId: kwdOrder,
        paymentId: kwdPay.payment.id,
        amount: 5.064,
        currency: 'KWD',
        idempotencyKey: 'h3-kwd-over',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    await h.refundLifecycle.createRefund({
      storeId,
      orderId: kwdOrder,
      paymentId: kwdPay.payment.id,
      amount: 5.063,
      currency: 'KWD',
      idempotencyKey: 'h3-kwd-rfd-2',
    });
    await h.refundLifecycle.processPendingRefundOutbox({ workerId: 'w-kwd-2', now });
    expect(h.state.payments.get(kwdPay.payment.id)?.['status']).toBe(PaymentStatus.refunded);
  });

  it('H-3: rejects missing/modified rawBody, rejects JSON.stringify fallback in controller, and ignores forged x-razorpay-event-id header', async () => {
    const h = buildRuntimeHarness();
    const now = new Date('2026-12-07T12:00:00Z');
    const rzpSecret = 'test_rzp_wh_secret_123';
    const rawRzpBody = Buffer.from(
      JSON.stringify({
        event: 'payment.captured',
        created_at: Math.floor(now.getTime() / 1000),
        payload: {
          payment: {
            entity: {
              id: 'pay_rzp_h3_no_evtid',
              amount: 5000,
              currency: 'INR',
            },
          },
        },
      }),
    );
    const expectedHashEventId = `rzp_sha256_${createHash('sha256').update(rawRzpBody).digest('hex')}`;
    const validRzpSig = createHmac('sha256', rzpSecret).update(rawRzpBody).digest('hex');

    // Controller rejects missing rawBody instead of synthesizing JSON.stringify(req.body)
    const controller = new WebhooksController(h.webhookIngestion);
    await expect(
      controller.handleWebhook('razorpay', {}, { body: { fake: true } } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Verifier rejects empty rawBody Buffer & modified rawBody
    const verifier = new WebhookSignatureVerifierService(makeConfig());
    expect(() =>
      verifier.verify('razorpay', {
        rawBody: Buffer.alloc(0),
        headers: { 'x-razorpay-signature': validRzpSig },
        now,
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      verifier.verify('razorpay', {
        rawBody: Buffer.from(`${rawRzpBody.toString('utf8')} `),
        headers: { 'x-razorpay-signature': validRzpSig },
        now,
      }),
    ).toThrow(UnauthorizedException);

    // Forged x-razorpay-event-id header cannot bypass replay protection
    const seededPaymentId = randomUUID();
    h.state.payments.set(seededPaymentId, {
      id: seededPaymentId,
      storeId: randomUUID(),
      checkoutSessionId: randomUUID(),
      orderId: null,
      provider: 'razorpay',
      providerPaymentId: 'pay_rzp_h3_no_evtid',
      idempotencyKey: 'rzp-no-evtid-pay',
      amount: 50,
      currency: 'INR',
      status: PaymentStatus.pending,
      verifiedCapturedAmount: null,
      verifiedCaptureSource: null,
      verifiedCapturedAt: null,
      rawMetadata: {},
      createdAt: now,
      updatedAt: now,
    });
    const firstDelivery = await h.webhookIngestion.ingestWebhook({
      provider: 'razorpay',
      rawBody: rawRzpBody,
      headers: {
        'x-razorpay-signature': validRzpSig,
        'x-razorpay-event-id': 'forged-header-1',
      },
      now,
    });
    expect(firstDelivery.duplicate).toBe(false);
    expect(firstDelivery.outcome).toBe('captured');
    expect(firstDelivery.eventId).toBe(expectedHashEventId);

    const forgedReplay = await h.webhookIngestion.ingestWebhook({
      provider: 'razorpay',
      rawBody: rawRzpBody,
      headers: {
        'x-razorpay-signature': validRzpSig,
        'x-razorpay-event-id': 'forged-header-2',
      },
      now,
    });
    expect(forgedReplay.duplicate).toBe(true);
    expect(forgedReplay.eventId).toBe(expectedHashEventId);
    expect(forgedReplay.outcome).toBe('duplicate_ignored');

    // Signed body event_id also overrides forged x-razorpay-event-id header
    const signedIdBody = Buffer.from(
      JSON.stringify({
        event_id: 'evt_rzp_signed_body_1',
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_rzp_h3_2', amount: 2500, currency: 'INR' } } },
      }),
    );
    const verifiedSigned = verifier.verify('razorpay', {
      rawBody: signedIdBody,
      headers: {
        'x-razorpay-signature': createHmac('sha256', rzpSecret).update(signedIdBody).digest('hex'),
        'x-razorpay-event-id': 'forged-override-attempt',
      },
      now,
    });
    expect(verifiedSigned.eventId).toBe('evt_rzp_signed_body_1');
  });

  it('H-4: durably recovers unmatched payment and refund webhooks with exponential backoff, jitter, dead-lettering, and manual replay', async () => {
    const stripeAdapter: PaymentGatewayProvider = {
      providerName: 'stripe',
      isSimulatedDemo: false,
      initiatePayment: async () => ({
        provider: 'stripe',
        providerPaymentId: 'pi_h4_early_1',
        status: PaymentStatus.pending,
        eventType: 'stripe.payment_intent.created',
        isSimulatedDemo: false,
        metadata: {},
      }),
      initiateRefund: async () => ({
        provider: 'stripe',
        initialStatus: RefundStatus.pending,
        eventType: 'refund.initiated',
        isSimulatedDemo: false,
        metadata: {},
      }),
      completeRefund: async (refundId) => ({
        providerRefundId: `re_h4_${refundId.slice(0, 6)}`,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      }),
    };

    const h = buildRuntimeHarness([stripeAdapter], {
      OUTBOX_MAX_ATTEMPTS: '2',
      OUTBOX_BACKOFF_BASE_MS: '100',
    });
    const t0 = new Date('2026-12-07T14:00:00Z');
    const stripeSecret = 'test_whsec_stripe_123';
    const signStripe = (rawBody: Buffer, ts = Math.floor(t0.getTime() / 1000)) => {
      const mac = createHmac('sha256', stripeSecret)
        .update(`${ts}.${rawBody.toString('utf8')}`)
        .digest('hex');
      return `t=${ts},v1=${mac}`;
    };

    // 1. Payment capture webhook arrives BEFORE payment exists -> queued in unmatched_pending with outbox job
    const rawEarlyCapture = Buffer.from(
      JSON.stringify({
        id: 'evt_h4_early_pay_1',
        type: 'payment_intent.succeeded',
        created: Math.floor(t0.getTime() / 1000),
        data: { object: { id: 'pi_h4_early_1', amount_received: 25000, currency: 'inr' } },
      }),
    );
    const earlyRes = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: rawEarlyCapture,
      headers: { 'stripe-signature': signStripe(rawEarlyCapture) },
      now: t0,
    });
    expect(earlyRes.outcome).toBe('unmatched_entity_pending');
    expect(earlyRes.webhookStatus).toBe('unmatched_pending');
    expect(earlyRes.webhookEventId).toBeTruthy();

    const initialOutbox = Array.from(h.state.outboxEvents.values()).filter(
      (o) => o['aggregateType'] === 'webhook_event' && o['eventType'] === 'webhook.recover',
    );
    expect(initialOutbox).toHaveLength(1);

    // 2. Retry #1 while payment is STILL missing -> retry_scheduled with exponential backoff + jitter
    const t1 = new Date(t0.getTime() + 10);
    const recRun1 = await h.webhookIngestion.processPendingWebhookRecoveries({ now: t1 });
    expect(recRun1.claimed).toBe(1);
    expect(recRun1.retried).toBe(1);

    const whAfterRun1 = h.state.webhookEvents.get(earlyRes.webhookEventId!);
    expect(whAfterRun1?.['status']).toBe('retry_scheduled');
    expect(whAfterRun1?.['attempts']).toBe(1);
    const nextAttempt = whAfterRun1?.['nextAttemptAt'] as Date;
    expect(nextAttempt).toBeInstanceOf(Date);
    expect(nextAttempt.getTime()).toBeGreaterThanOrEqual(t1.getTime() + 90);

    // Before nextAttemptAt -> not claimed prematurely
    const recBeforeDue = await h.webhookIngestion.processPendingWebhookRecoveries({
      now: new Date(nextAttempt.getTime() - 5),
    });
    expect(recBeforeDue.claimed).toBe(0);

    // Retry #2 after backoff -> reaches maxAttempts=2 -> dead_lettered
    const t2 = new Date(nextAttempt.getTime() + 5);
    const recRun2 = await h.webhookIngestion.processPendingWebhookRecoveries({ now: t2 });
    expect(recRun2.deadLettered).toBe(1);
    const whDead = h.state.webhookEvents.get(earlyRes.webhookEventId!);
    expect(whDead?.['status']).toBe('dead_lettered');
    expect(whDead?.['deadLetteredAt']).toBeInstanceOf(Date);
    expect(whDead?.['processedAt']).toBeNull();

    // 3. Payment & order now appear; manually verify unverified webhook replay is forbidden
    const storeId = randomUUID();
    const userId = randomUUID();
    const sessionId = randomUUID();
    const orderId = randomUUID();
    h.state.stores.set(storeId, { id: storeId, status: StoreStatus.active });
    h.state.checkoutSessions.set(sessionId, {
      id: sessionId,
      storeId,
      userId,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(t0.getTime() + 3_600_000),
      grandTotal: 250,
      currency: 'INR',
    });
    h.state.orders.set(orderId, {
      id: orderId,
      storeId,
      userId,
      checkoutSessionId: sessionId,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.pending,
      grandTotal: 250,
      currency: 'INR',
    });

    const initiated = await h.paymentRuntime.initiatePayment({
      storeId,
      checkoutSessionId: sessionId,
      orderId,
      provider: 'stripe',
      idempotencyKey: 'h4-pay-late-1',
      amount: 250,
      currency: 'INR',
      expectedUserId: userId,
      now: t2,
    });
    expect(initiated.payment.status).toBe(PaymentStatus.pending);

    // Security check: replay refuses tampered/unverified webhook record
    const unverifiedId = randomUUID();
    h.state.webhookEvents.set(unverifiedId, {
      id: unverifiedId,
      provider: 'stripe',
      eventId: 'evt_unverified_fake',
      eventType: 'payment_intent.succeeded',
      status: 'dead_lettered',
      signatureVerified: false,
      verifiedAt: null,
      verificationMethod: null,
      rawBodySha256: null,
      payload: {},
      attempts: 2,
      deadLetteredAt: t2,
      processedAt: null,
      rejectedAt: null,
      createdAt: t0,
    });
    await expect(
      h.webhookIngestion.replayDeadLetterWebhook(unverifiedId, 'admin-1', t2),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    // Valid manual admin replay recovers the payment cleanly!
    const t3 = new Date(t2.getTime() + 1_000);
    const replayRes = await h.webhookIngestion.replayDeadLetterWebhook(
      earlyRes.webhookEventId!,
      'admin-1',
      t3,
    );
    expect(replayRes.replayed).toBe(true);
    expect(replayRes.webhookStatus).toBe('processed');
    expect(replayRes.processingOutcome).toBe('captured');
    expect(h.state.payments.get(initiated.payment.id)?.['status']).toBe(PaymentStatus.paid);
    expect(h.state.orders.get(orderId)?.['status']).toBe(OrderStatus.confirmed);

    // 4. Refund webhook arrives BEFORE refund row exists -> recovers cleanly once refund exists
    const rawEarlyRefund = Buffer.from(
      JSON.stringify({
        id: 'evt_h4_early_rfd_1',
        type: 'refund.updated',
        created: Math.floor(t3.getTime() / 1000),
        data: {
          object: {
            id: 're_h4_late_1',
            payment_intent: 'pi_h4_early_1',
            amount: 10000,
            currency: 'inr',
            status: 'succeeded',
          },
        },
      }),
    );
    const earlyRfdRes = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: rawEarlyRefund,
      headers: { 'stripe-signature': signStripe(rawEarlyRefund, Math.floor(t3.getTime() / 1000)) },
      now: t3,
    });
    expect(earlyRfdRes.outcome).toBe('unmatched_entity_pending');

    const refundId = randomUUID();
    h.state.refunds.set(refundId, {
      id: refundId,
      storeId,
      orderId,
      checkoutSessionId: sessionId,
      paymentId: initiated.payment.id,
      provider: 'stripe',
      providerRefundId: 're_h4_late_1',
      idempotencyKey: 'h4-rfd-late-1',
      providerAttemptState: 'queued',
      amount: 100,
      currency: 'INR',
      status: RefundStatus.pending,
      createdAt: t3,
      updatedAt: t3,
    });

    const reconRes = await h.reconciliation.runReconciliation(new Date(t3.getTime() + 50));
    expect(reconRes.recoveredWebhooks).toBe(1);
    expect(h.state.refunds.get(refundId)?.['status']).toBe(RefundStatus.succeeded);
    expect(h.state.payments.get(initiated.payment.id)?.['status']).toBe(
      PaymentStatus.partially_refunded,
    );
    expect(h.state.webhookEvents.get(earlyRfdRes.webhookEventId!)?.['status']).toBe('processed');

    // 5. Unsupported event -> immediately processed without queueing retries
    const rawUnsupported = Buffer.from(
      JSON.stringify({
        id: 'evt_h4_unsupported_1',
        type: 'customer.updated',
        created: Math.floor(t3.getTime() / 1000),
        data: { object: { id: 'cus_123' } },
      }),
    );
    const outboxBeforeUnsupported = h.state.outboxEvents.size;
    const unsupportedRes = await h.webhookIngestion.ingestWebhook({
      provider: 'stripe',
      rawBody: rawUnsupported,
      headers: { 'stripe-signature': signStripe(rawUnsupported, Math.floor(t3.getTime() / 1000)) },
      now: t3,
    });
    expect(unsupportedRes.outcome).toBe('unsupported_event_recorded');
    expect(unsupportedRes.webhookStatus).toBe('processed');
    expect(h.state.outboxEvents.size).toBe(outboxBeforeUnsupported);
  });

  it('H-4: rejects mismatched webhooks with durable state, prevents duplicate PaymentEvents, handles concurrent duplicates, worker crashes, and expired lease takeover', async () => {
    const gateway: PaymentGatewayProvider = {
      providerName: 'razorpay',
      isSimulatedDemo: false,
      initiatePayment: async (req) => ({
        provider: 'razorpay',
        providerPaymentId:
          req.idempotencyKey === 'h4-crash-pay-key' ? 'pay_h4_crash_target' : 'pay_h4_conc_1',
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
      completeRefund: async (id) => ({
        providerRefundId: `rfd_${id.slice(0, 6)}`,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      }),
    };

    const h = buildRuntimeHarness([gateway], {
      OUTBOX_MAX_ATTEMPTS: '3',
      OUTBOX_BACKOFF_BASE_MS: '100',
    });
    const now = new Date('2026-12-07T14:30:00Z');
    const signRzp = (buf: Buffer) =>
      createHmac('sha256', 'test_rzp_wh_secret_123').update(buf).digest('hex');

    const storeId = randomUUID();
    const userId = randomUUID();
    const sessionId = randomUUID();
    const orderId = randomUUID();
    h.state.stores.set(storeId, { id: storeId, status: StoreStatus.active });
    h.state.checkoutSessions.set(sessionId, {
      id: sessionId,
      storeId,
      userId,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(now.getTime() + 3_600_000),
      grandTotal: 100,
      currency: 'INR',
    });
    h.state.orders.set(orderId, {
      id: orderId,
      storeId,
      userId,
      checkoutSessionId: sessionId,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.pending,
      grandTotal: 100,
      currency: 'INR',
    });

    await h.paymentRuntime.initiatePayment({
      storeId,
      checkoutSessionId: sessionId,
      orderId,
      provider: 'razorpay',
      idempotencyKey: 'h4-conc-pay-1',
      amount: 100,
      currency: 'INR',
      expectedUserId: userId,
      now,
    });

    // 1. Amount mismatch -> durable rejected state (processedAt stays null), 1 conflict PaymentEvent,
    //    and duplicate retry does NOT create a second PaymentEvent or throw in a loop
    const rawMismatch = Buffer.from(
      JSON.stringify({
        event_id: 'evt_h4_amt_mismatch',
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_h4_conc_1', amount: 8000, currency: 'INR' } } },
      }),
    );
    await expect(
      h.webhookIngestion.ingestWebhook({
        provider: 'razorpay',
        rawBody: rawMismatch,
        headers: { 'x-razorpay-signature': signRzp(rawMismatch) },
        now,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    const whMismatch = Array.from(h.state.webhookEvents.values()).find(
      (w) => w['eventId'] === 'evt_h4_amt_mismatch',
    );
    expect(whMismatch?.['status']).toBe('rejected');
    expect(whMismatch?.['processingOutcome']).toBe('amount_mismatch');
    expect(whMismatch?.['processedAt']).toBeNull();
    expect(whMismatch?.['rejectedAt']).toBeInstanceOf(Date);
    expect(
      h.state.paymentEvents.filter((e) => e['providerEventId'] === 'evt_h4_amt_mismatch'),
    ).toHaveLength(1);

    const retryMismatch = await h.webhookIngestion.ingestWebhook({
      provider: 'razorpay',
      rawBody: rawMismatch,
      headers: { 'x-razorpay-signature': signRzp(rawMismatch) },
      now: new Date(now.getTime() + 1_000),
    });
    expect(retryMismatch.duplicate).toBe(true);
    expect(retryMismatch.accepted).toBe(false);
    expect(retryMismatch.webhookStatus).toBe('rejected');
    expect(retryMismatch.processingOutcome).toBe('amount_mismatch');
    expect(
      h.state.paymentEvents.filter((e) => e['providerEventId'] === 'evt_h4_amt_mismatch'),
    ).toHaveLength(1);

    // 2. Concurrent duplicate deliveries of valid capture webhook -> single settlement & single PaymentEvent
    const rawValidCap = Buffer.from(
      JSON.stringify({
        event_id: 'evt_h4_conc_cap_1',
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_h4_conc_1', amount: 10000, currency: 'INR' } } },
      }),
    );
    const [d1, d2] = await Promise.all([
      h.webhookIngestion.ingestWebhook({
        provider: 'razorpay',
        rawBody: rawValidCap,
        headers: { 'x-razorpay-signature': signRzp(rawValidCap) },
        now,
      }),
      h.webhookIngestion.ingestWebhook({
        provider: 'razorpay',
        rawBody: rawValidCap,
        headers: { 'x-razorpay-signature': signRzp(rawValidCap) },
        now,
      }),
    ]);
    const outcomes = [d1, d2];
    expect(outcomes.filter((r) => !r.duplicate && r.outcome === 'captured')).toHaveLength(1);
    expect(outcomes.filter((r) => r.duplicate && r.outcome === 'duplicate_ignored')).toHaveLength(
      1,
    );
    expect(
      h.state.paymentEvents.filter((e) => e['providerEventId'] === 'evt_h4_conc_cap_1'),
    ).toHaveLength(1);

    // 3. Worker crash during webhook recovery & expired lease takeover with claimVersion fencing
    const earlySessionId = randomUUID();
    const earlyOrderId = randomUUID();
    const rawCrashWh = Buffer.from(
      JSON.stringify({
        event_id: 'evt_h4_crash_rec_1',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_h4_crash_target',
              amount: 5000,
              currency: 'INR',
              notes: { idempotency_key: 'h4-crash-pay-key' },
            },
          },
        },
      }),
    );
    const queuedRes = await h.webhookIngestion.ingestWebhook({
      provider: 'razorpay',
      rawBody: rawCrashWh,
      headers: { 'x-razorpay-signature': signRzp(rawCrashWh) },
      now,
    });
    expect(queuedRes.webhookStatus).toBe('unmatched_pending');

    // Worker A claims lease (version 1) and crashes before completing
    const crashedLeases = await h.outboxService.claimPendingBatch({
      workerId: 'worker-crashed-a',
      aggregateType: 'webhook_event',
      eventType: 'webhook.recover',
      leaseDurationMs: 1_000,
      now,
    });
    expect(crashedLeases).toHaveLength(1);

    // Target payment now appears; Worker B claims after lease expiry and recovers
    h.state.checkoutSessions.set(earlySessionId, {
      id: earlySessionId,
      storeId,
      userId,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(now.getTime() + 3_600_000),
      grandTotal: 50,
      currency: 'INR',
    });
    h.state.orders.set(earlyOrderId, {
      id: earlyOrderId,
      storeId,
      userId,
      checkoutSessionId: earlySessionId,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.pending,
      grandTotal: 50,
      currency: 'INR',
    });
    const latePay = await h.paymentRuntime.initiatePayment({
      storeId,
      checkoutSessionId: earlySessionId,
      orderId: earlyOrderId,
      provider: 'razorpay',
      idempotencyKey: 'h4-crash-pay-key',
      amount: 50,
      currency: 'INR',
      expectedUserId: userId,
      now,
    });

    const tExpired = new Date(now.getTime() + 2_000);
    const workerBRes = await h.webhookIngestion.processPendingWebhookRecoveries({
      workerId: 'worker-b-takeover',
      now: tExpired,
    });
    expect(workerBRes.recovered).toBe(1);
    expect(h.state.payments.get(latePay.payment.id)?.['status']).toBe(PaymentStatus.paid);
    expect(h.state.webhookEvents.get(queuedRes.webhookEventId!)?.['status']).toBe('processed');

    // Stale Worker A wakes up and attempts failClaimed -> fencing rejects it safely
    const staleFail = await h.outboxService.failClaimed(crashedLeases[0]!, new Error('late boom'), {
      now: new Date(tExpired.getTime() + 500),
    });
    expect(staleFail.updated).toBe(false);
    expect(h.state.webhookEvents.get(queuedRes.webhookEventId!)?.['status']).toBe('processed');

    // 4. Mismatched providerPaymentId matched via notes.idempotency_key -> quarantined as rejected
    const rawProviderIdMismatch = Buffer.from(
      JSON.stringify({
        event_id: 'evt_h4_pid_mismatch',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_wrong_provider_id_999',
              amount: 10000,
              currency: 'INR',
              notes: { idempotency_key: 'h4-conc-pay-1' },
            },
          },
        },
      }),
    );
    await expect(
      h.webhookIngestion.ingestWebhook({
        provider: 'razorpay',
        rawBody: rawProviderIdMismatch,
        headers: { 'x-razorpay-signature': signRzp(rawProviderIdMismatch) },
        now,
      }),
    ).rejects.toThrow(/provider_payment_id_mismatch/);
    const pidMismatchRow = Array.from(h.state.webhookEvents.values()).find(
      (w) => w['eventId'] === 'evt_h4_pid_mismatch',
    );
    expect(pidMismatchRow?.['status']).toBe('rejected');
    expect(pidMismatchRow?.['processingOutcome']).toBe('provider_payment_id_mismatch');
    expect(pidMismatchRow?.['processedAt']).toBeNull();
  });

  it('H-5: prevents reconciliation starvation with bounded batches/nextAttemptAt and isolates per-item errors cleanly', async () => {
    const t0 = new Date('2026-12-07T16:00:00Z');
    const pollingGateway: PaymentGatewayProvider = {
      providerName: 'stripe',
      isSimulatedDemo: false,
      initiatePayment: async () => ({
        provider: 'stripe',
        providerPaymentId: 'pi_unused',
        status: PaymentStatus.pending,
        eventType: 'stripe.created',
        isSimulatedDemo: false,
        metadata: {},
      }),
      initiateRefund: async () => ({
        provider: 'stripe',
        initialStatus: RefundStatus.pending,
        eventType: 'refund.initiated',
        isSimulatedDemo: false,
        metadata: {},
      }),
      completeRefund: async (id) => ({
        providerRefundId: id,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      }),
      fetchPaymentStatus: vi.fn(async (providerPaymentId: string) => {
        if (providerPaymentId === 'pi_h5_fail_1' || providerPaymentId === 'pi_h5_fail_2') {
          const err = new Error('Stripe 503 upstream timeout') as Error & { statusCode: number };
          err.statusCode = 503;
          throw err;
        }
        return {
          providerPaymentId,
          state: 'captured' as const,
          verifiedAmount: 150,
          verifiedCurrency: 'INR',
          capturedAt: t0,
          failureReason: null,
        };
      }),
    };

    const h = buildRuntimeHarness([pollingGateway], {
      PAYMENT_RECONCILE_BATCH_SIZE: '2',
      PAYMENT_RECONCILE_MAX_BATCHES: '1',
      PAYMENT_RECONCILE_MAX_ATTEMPTS: '2',
      PAYMENT_RECONCILE_BACKOFF_BASE_MS: '500',
      PAYMENT_RECONCILE_BACKOFF_MAX_MS: '2000',
    });

    const storeId = randomUUID();
    const pIds = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const piRefs = ['pi_h5_fail_1', 'pi_h5_fail_2', 'pi_h5_ok_3', 'pi_h5_ok_4'];

    for (let i = 0; i < 4; i += 1) {
      h.state.payments.set(pIds[i]!, {
        id: pIds[i]!,
        storeId,
        orderId: null,
        checkoutSessionId: randomUUID(),
        provider: 'stripe',
        providerPaymentId: piRefs[i]!,
        idempotencyKey: `h5-starve-${i}`,
        amount: 150,
        verifiedCapturedAmount: null,
        verifiedCaptureSource: null,
        verifiedCapturedAt: null,
        currency: 'INR',
        status: PaymentStatus.pending,
        createdAt: new Date(t0.getTime() - (40 - i) * 60_000),
      });
    }

    // Run 1 claims oldest batch (pi_h5_fail_1, pi_h5_fail_2): isolates transient failures with backoff
    const run1 = await h.reconciliation.runReconciliation(t0);
    expect(run1.scannedStuckPayments).toBe(2);
    expect(run1.retriedPayments).toBe(2);
    expect(run1.providerErrors).toBe(2);
    expect(run1.reconciledPaymentsCaptured).toBe(0);

    // Run 2 at t0 + 100ms (before failed items' nextAttemptAt!) MUST advance to pi_h5_ok_3 & pi_h5_ok_4
    const run2 = await h.reconciliation.runReconciliation(new Date(t0.getTime() + 100));
    expect(run2.scannedStuckPayments).toBe(2);
    expect(run2.reconciledPaymentsCaptured).toBe(2);
    expect(h.state.payments.get(pIds[2]!)?.['status']).toBe(PaymentStatus.paid);
    expect(h.state.payments.get(pIds[3]!)?.['status']).toBe(PaymentStatus.paid);

    // Run 3 after backoff deadline: failing items hit maxAttempts=2 and dead-letter cleanly
    const run3 = await h.reconciliation.runReconciliation(new Date(t0.getTime() + 1_000));
    expect(run3.deadLetteredPayments).toBe(2);

    // Single batch mixed failure + success (one failing item never blocks sibling item)
    const errPayId = randomUUID();
    const okPayId = randomUUID();
    h.state.payments.set(errPayId, {
      id: errPayId,
      storeId,
      orderId: null,
      checkoutSessionId: randomUUID(),
      provider: 'stripe',
      providerPaymentId: 'pi_h5_fail_1',
      idempotencyKey: 'h5-mix-err',
      amount: 150,
      verifiedCapturedAmount: null,
      verifiedCaptureSource: null,
      verifiedCapturedAt: null,
      currency: 'INR',
      status: PaymentStatus.pending,
      createdAt: new Date(t0.getTime() - 25 * 60_000),
    });
    h.state.payments.set(okPayId, {
      id: okPayId,
      storeId,
      orderId: null,
      checkoutSessionId: randomUUID(),
      provider: 'stripe',
      providerPaymentId: 'pi_h5_mix_ok',
      idempotencyKey: 'h5-mix-ok',
      amount: 150,
      verifiedCapturedAmount: null,
      verifiedCaptureSource: null,
      verifiedCapturedAt: null,
      currency: 'INR',
      status: PaymentStatus.pending,
      createdAt: new Date(t0.getTime() - 20 * 60_000),
    });

    const mixRun = await h.reconciliation.runReconciliation(new Date(t0.getTime() + 2_000));
    expect(mixRun.retriedPayments).toBe(1);
    expect(mixRun.reconciledPaymentsCaptured).toBe(1);
    expect(h.state.payments.get(okPayId)?.['status']).toBe(PaymentStatus.paid);

    const snapshot = await h.reconciliation.getObservabilitySnapshot(
      new Date(t0.getTime() + 2_000),
    );
    expect(snapshot.metrics.paymentsReconciled).toBe(3);
    expect(snapshot.metrics.reconciliationProviderErrors).toBeGreaterThanOrEqual(5);
    expect(snapshot.reconciliation.lastSuccessfulAt).toBe(
      new Date(t0.getTime() + 2_000).toISOString(),
    );
    expect(snapshot.reconciliation.lastDurationMs).toEqual(expect.any(Number));
  });

  it('H-5: reconciles real-provider partial/full refunds, rejects unverified/wrong amounts, records unsupported providers without demo routing, and fences expired leases', async () => {
    const t0 = new Date('2026-12-07T16:30:00Z');
    const fetchRefundSpy = vi.fn(async (input: { providerRefundId: string | null }) => {
      if (input.providerRefundId === 're_h5_bad_amt') {
        return {
          providerRefundId: 're_h5_bad_amt',
          state: 'succeeded' as const,
          verifiedAmount: 999,
          verifiedCurrency: 'INR',
          settledAt: t0,
          failureReason: null,
        };
      }
      return {
        providerRefundId: input.providerRefundId,
        state: 'succeeded' as const,
        verifiedAmount: input.providerRefundId === 're_h5_part1' ? 40 : 60,
        verifiedCurrency: 'INR',
        settledAt: t0,
        failureReason: null,
      };
    });

    const stripeGateway: PaymentGatewayProvider = {
      providerName: 'stripe',
      isSimulatedDemo: false,
      initiatePayment: async () => ({
        provider: 'stripe',
        providerPaymentId: 'pi_h5_rfd',
        status: PaymentStatus.pending,
        eventType: 'stripe.created',
        isSimulatedDemo: false,
        metadata: {},
      }),
      initiateRefund: async () => ({
        provider: 'stripe',
        initialStatus: RefundStatus.pending,
        eventType: 'refund.initiated',
        isSimulatedDemo: false,
        metadata: {},
      }),
      completeRefund: vi.fn(async () => ({
        providerRefundId: 'unused',
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      })),
      fetchRefundStatus: fetchRefundSpy,
    };

    const legacyUnsupportedGateway: PaymentGatewayProvider = {
      providerName: 'legacygw',
      isSimulatedDemo: false,
      initiatePayment: async () => ({
        provider: 'legacygw',
        providerPaymentId: 'leg_1',
        status: PaymentStatus.pending,
        eventType: 'leg.created',
        isSimulatedDemo: false,
        metadata: {},
      }),
      initiateRefund: async () => ({
        provider: 'legacygw',
        initialStatus: RefundStatus.pending,
        eventType: 'leg.refund.init',
        isSimulatedDemo: false,
        metadata: {},
      }),
      completeRefund: async (id) => ({
        providerRefundId: id,
        status: RefundStatus.succeeded,
        eventType: 'leg.refund.done',
        metadata: {},
      }),
    };

    const h = buildRuntimeHarness([stripeGateway, legacyUnsupportedGateway], {
      PAYMENT_RECONCILE_BATCH_SIZE: '10',
      PAYMENT_RECONCILE_MAX_BATCHES: '2',
      PAYMENT_RECONCILE_MAX_ATTEMPTS: '2',
      PAYMENT_RECONCILE_BACKOFF_BASE_MS: '100',
    });

    const storeId = randomUUID();
    const orderId = randomUUID();
    const payId = randomUUID();
    h.state.orders.set(orderId, {
      id: orderId,
      storeId,
      status: OrderStatus.confirmed,
      paymentStatus: PaymentStatus.paid,
      grandTotal: 100,
      currency: 'INR',
    });
    h.state.payments.set(payId, {
      id: payId,
      storeId,
      orderId,
      checkoutSessionId: randomUUID(),
      provider: 'stripe',
      providerPaymentId: 'pi_h5_rfd',
      idempotencyKey: 'pay-h5-rfd',
      amount: 100,
      verifiedCapturedAmount: 100,
      verifiedCaptureSource: 'webhook',
      verifiedCapturedAt: new Date(t0.getTime() - 7_200_000),
      currency: 'INR',
      status: PaymentStatus.paid,
      createdAt: new Date(t0.getTime() - 7_200_000),
    });

    // 1. Partial real refund (40 INR), mismatched-amount refund, legacygw unsupported, unregistered razorpay
    const r1Id = randomUUID();
    const rBadId = randomUUID();
    const rLegacyId = randomUUID();
    const rUnregRzpId = randomUUID();
    const staleCreated = new Date(t0.getTime() - 3_600_000);

    h.state.refunds.set(r1Id, {
      id: r1Id,
      storeId,
      orderId,
      paymentId: payId,
      provider: 'stripe',
      providerRefundId: 're_h5_part1',
      idempotencyKey: 'rfd-h5-1',
      providerAttemptState: 'queued',
      amount: 40,
      currency: 'INR',
      status: RefundStatus.pending,
      createdAt: staleCreated,
    });
    h.state.refunds.set(rBadId, {
      id: rBadId,
      storeId,
      orderId,
      paymentId: payId,
      provider: 'stripe',
      providerRefundId: 're_h5_bad_amt',
      idempotencyKey: 'rfd-h5-bad',
      providerAttemptState: 'queued',
      amount: 20,
      currency: 'INR',
      status: RefundStatus.pending,
      createdAt: staleCreated,
    });
    h.state.refunds.set(rLegacyId, {
      id: rLegacyId,
      storeId,
      orderId,
      paymentId: payId,
      provider: 'legacygw',
      providerRefundId: 'leg_rfd_1',
      idempotencyKey: 'rfd-h5-legacy',
      providerAttemptState: 'queued',
      amount: 10,
      currency: 'INR',
      status: RefundStatus.pending,
      createdAt: staleCreated,
    });
    h.state.refunds.set(rUnregRzpId, {
      id: rUnregRzpId,
      storeId,
      orderId,
      paymentId: payId,
      provider: 'razorpay',
      providerRefundId: 'rfnd_rzp_unreg',
      idempotencyKey: 'rfd-h5-rzp-unreg',
      providerAttemptState: 'queued',
      amount: 10,
      currency: 'INR',
      status: RefundStatus.pending,
      createdAt: staleCreated,
    });

    const summary1 = await h.reconciliation.runReconciliation(t0);
    expect(summary1.scannedStuckRefunds).toBe(4);
    expect(summary1.reconciledRefundsSucceeded).toBe(1);
    expect(summary1.deadLetteredRefunds).toBe(1);
    expect(summary1.unsupportedRefunds).toBe(2);
    expect(h.state.refunds.get(r1Id)?.['status']).toBe(RefundStatus.succeeded);
    expect(h.state.refunds.get(rBadId)?.['status']).toBe(RefundStatus.pending);
    expect(h.state.payments.get(payId)?.['status']).toBe(PaymentStatus.partially_refunded);
    expect(
      h.state.paymentEvents.some((e) => e['eventType'] === 'refund.reconciliation_unsupported'),
    ).toBe(true);
    expect(
      h.state.paymentEvents.some((e) => e['eventType'] === 'refund.reconciliation_amount_mismatch'),
    ).toBe(true);

    // 2. Remaining partial refund (60 INR) reconciles via expired-lease takeover with fencing -> full refunded
    const r2Id = randomUUID();
    h.state.refunds.set(r2Id, {
      id: r2Id,
      storeId,
      orderId,
      paymentId: payId,
      provider: 'stripe',
      providerRefundId: 're_h5_part2',
      idempotencyKey: 'rfd-h5-2',
      providerAttemptState: 'queued',
      amount: 60,
      currency: 'INR',
      status: RefundStatus.pending,
      createdAt: staleCreated,
    });
    // Pre-seed expired outbox lease held by crashed Worker A (version 1)
    const preLeaseId = randomUUID();
    h.state.outboxEvents.set(preLeaseId, {
      id: preLeaseId,
      storeId,
      aggregateType: 'refund',
      aggregateId: r2Id,
      eventType: 'refund.reconcile',
      payload: { refundId: r2Id },
      attempts: 0,
      claimedBy: 'worker-crashed',
      claimToken: randomUUID(),
      claimVersion: 1n,
      claimExpiresAt: new Date(t0.getTime() + 500),
      nextAttemptAt: t0,
      deadLetteredAt: null,
      processedAt: null,
      createdAt: t0,
    });
    const staleLeaseSnapshot = {
      id: preLeaseId,
      claimToken: h.state.outboxEvents.get(preLeaseId)!['claimToken'] as string,
      claimVersion: 1n,
    };

    const tAfterExpiry = new Date(t0.getTime() + 1_000);
    const summary2 = await h.reconciliation.runReconciliation(tAfterExpiry);
    expect(summary2.reconciledRefundsSucceeded).toBe(1);
    expect(h.state.refunds.get(r2Id)?.['status']).toBe(RefundStatus.succeeded);
    expect(h.state.payments.get(payId)?.['status']).toBe(PaymentStatus.refunded);
    expect(h.state.orders.get(orderId)?.['status']).toBe(OrderStatus.refunded);

    // Crashed Worker A attempting stale completion throws StaleOutboxLeaseError cleanly
    await expect(
      h.prisma.$transaction((tx) =>
        h.outboxService.completeClaimed(tx, staleLeaseSnapshot, tAfterExpiry),
      ),
    ).rejects.toThrow(/stale or superseded/i);

    // Re-running reconciliation does NOT double-settle already-succeeded refunds
    const summaryDup = await h.reconciliation.runReconciliation(
      new Date(tAfterExpiry.getTime() + 500),
    );
    expect(summaryDup.reconciledRefundsSucceeded).toBe(0);
    expect(
      h.state.paymentEvents.filter((e) => e['eventType'] === 'refund.reconciled_succeeded'),
    ).toHaveLength(2);
  });
});
