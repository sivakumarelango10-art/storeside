import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  CheckoutSessionStatus,
  OrderStatus,
  PaymentStatus,
  PlatformRole,
  Prisma,
  RefundStatus,
  StoreRole,
} from '@prisma/client';
import { createHmac, generateKeyPairSync, randomUUID } from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { ERROR_CODES } from '../src/common/constants/error-codes';
import { validateEnv, ValidatedEnv } from '../src/config/env.validation';
import { PrismaService } from '../src/database/prisma.service';
import { DemoPaymentGatewayService } from '../src/modules/payments/demo-payment-gateway.service';
import { PaymentGatewayProvider } from '../src/modules/payments/payment-gateway.interface';
import { PaymentGatewayRegistry } from '../src/modules/payments/payment-gateway.registry';
import { SupabaseService } from '../src/modules/supabase/supabase.service';
import { WorkerAppModule } from '../src/modules/worker.app.module';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_CUSTOMER_ID = '77777777-7777-4777-8777-777777777777';
const MERCHANT_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const STORE_ID = '44444444-4444-4444-8444-444444444444';
const SESSION_ID = '55555555-5555-4555-8555-555555555555';
const OTHER_SESSION_ID = '88888888-8888-4888-8888-888888888888';
const ORDER_ID = '66666666-6666-4666-8666-666666666666';

function createE2ePrismaDouble() {
  const state = {
    users: new Map<string, Record<string, unknown>>(),
    storeMembers: new Map<string, Record<string, unknown>>(),
    checkoutSessions: new Map<string, Record<string, unknown>>(),
    orders: new Map<string, Record<string, unknown>>(),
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

  const tx: Record<string, unknown> = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => state.users.get(where.id) ?? null,
    },
    storeMember: {
      findFirst: async ({ where }: { where: { storeId?: string; userId?: string } }) =>
        Array.from(state.storeMembers.values()).find(
          (m) => m['storeId'] === where.storeId && m['userId'] === where.userId,
        ) ?? null,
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
          : Array.from(state.payments.values()).find(
              (p) => p['idempotencyKey'] === where.idempotencyKey,
            );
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
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.refunds.get(where.id) ?? null,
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
          const e = new Error('Unique webhook') as Error & { code: string };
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

  return {
    state,
    prisma: {
      ...tx,
      isConfigured: () => true,
      ping: async () => true,
      $transaction: async <T>(fn: (t: Prisma.TransactionClient) => Promise<T>): Promise<T> =>
        fn(tx as unknown as Prisma.TransactionClient),
    },
    reset() {
      state.users.clear();
      state.storeMembers.clear();
      state.checkoutSessions.clear();
      state.orders.clear();
      state.orderStatusHistory.length = 0;
      state.payments.clear();
      state.paymentEvents.length = 0;
      state.refunds.clear();
      state.webhookEvents.clear();
      state.outboxEvents.clear();
      state.auditLogs.length = 0;

      state.users.set(CUSTOMER_ID, {
        id: CUSTOMER_ID,
        email: 'customer@example.com',
        fullName: 'Customer',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      });
      state.users.set(OTHER_CUSTOMER_ID, {
        id: OTHER_CUSTOMER_ID,
        email: 'other-customer@example.com',
        fullName: 'Other Customer',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      });
      state.users.set(MERCHANT_ID, {
        id: MERCHANT_ID,
        email: 'merchant@example.com',
        fullName: 'Merchant',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      });
      state.users.set(ADMIN_ID, {
        id: ADMIN_ID,
        email: 'admin@example.com',
        fullName: 'Admin',
        avatarUrl: null,
        platformRole: PlatformRole.super_admin,
        isActive: true,
      });
      state.storeMembers.set('mem-1', {
        id: 'mem-1',
        storeId: STORE_ID,
        userId: MERCHANT_ID,
        role: StoreRole.owner,
        status: 'active',
        permissions: [],
        store: { id: STORE_ID, status: 'active' },
      });
      state.checkoutSessions.set(SESSION_ID, {
        id: SESSION_ID,
        storeId: STORE_ID,
        userId: CUSTOMER_ID,
        status: CheckoutSessionStatus.open,
        expiresAt: new Date(Date.now() + 3_600_000),
        grandTotal: 100,
        currency: 'INR',
      });
      state.checkoutSessions.set(OTHER_SESSION_ID, {
        id: OTHER_SESSION_ID,
        storeId: STORE_ID,
        userId: OTHER_CUSTOMER_ID,
        status: CheckoutSessionStatus.open,
        expiresAt: new Date(Date.now() + 3_600_000),
        grandTotal: 100,
        currency: 'INR',
      });
      state.orders.set(ORDER_ID, {
        id: ORDER_ID,
        storeId: STORE_ID,
        userId: CUSTOMER_ID,
        checkoutSessionId: SESSION_ID,
        status: OrderStatus.pending,
        paymentStatus: PaymentStatus.pending,
        grandTotal: 100,
        currency: 'INR',
      });
    },
  };
}

describe('Phase 2 Stage 2 HTTP E2E: Webhooks, Payments, Merchant Refunds & Admin Observability', () => {
  let app: INestApplication;
  let workerApp: INestApplication;
  const mockDb = createE2ePrismaDouble();

  beforeAll(async () => {
    const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = publicKey.export({ format: 'jwk' });
    process.env['NODE_ENV'] = 'test';
    process.env['DEMO_PAYMENTS_ENABLED'] = 'true';
    process.env['RAZORPAY_WEBHOOK_SECRET'] = 'e2e_rzp_secret_123';
    process.env['GOOGLE_OIDC_JWKS'] = JSON.stringify({
      keys: [{ ...jwk, kid: 'k1', use: 'sig', alg: 'RS256' }],
    });

    const supabaseStub = {
      verifyUserToken: async (token: string) => {
        if (token === 'cust-tok') return { userId: CUSTOMER_ID, email: 'customer@example.com' };
        if (token === 'cust2-tok')
          return { userId: OTHER_CUSTOMER_ID, email: 'other-customer@example.com' };
        if (token === 'merch-tok') return { userId: MERCHANT_ID, email: 'merchant@example.com' };
        if (token === 'admin-tok') return { userId: ADMIN_ID, email: 'admin@example.com' };
        throw new Error('Unauthorized');
      },
    };

    const razorpayAdapter: PaymentGatewayProvider = {
      providerName: 'razorpay',
      isSimulatedDemo: false,
      initiatePayment: async () => ({
        provider: 'razorpay',
        providerPaymentId: 'pay_e2e_rzp_1',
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
        providerRefundId: `rfd_e2e_${refundId.slice(0, 8)}`,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      }),
    };

    const stripeAdapter: PaymentGatewayProvider = {
      providerName: 'stripe',
      isSimulatedDemo: false,
      initiatePayment: async (req) => ({
        provider: 'stripe',
        providerPaymentId: `pi_e2e_${req.currency.toLowerCase()}`,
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
        providerRefundId: `re_e2e_${refundId.slice(0, 8)}`,
        status: RefundStatus.succeeded,
        eventType: 'refund.succeeded',
        metadata: {},
      }),
    };

    const testEnv = validateEnv({
      NODE_ENV: 'test',
      DEMO_PAYMENTS_ENABLED: 'true',
      RAZORPAY_WEBHOOK_SECRET: 'e2e_rzp_secret_123',
      STRIPE_WEBHOOK_SECRET: 'e2e_whsec_stripe_123',
      WEBHOOK_RECOVERY_MAX_ATTEMPTS: '2',
      WEBHOOK_RECOVERY_BACKOFF_BASE_MS: '10',
      WEBHOOK_RECOVERY_BACKOFF_MAX_MS: '50',
      GOOGLE_OIDC_JWKS: process.env['GOOGLE_OIDC_JWKS'],
    });
    const configStub = {
      get: <K extends keyof ValidatedEnv>(key: K) => testEnv[key],
    } as ConfigService<ValidatedEnv, true>;

    const apiMod = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(configStub)
      .overrideProvider(PrismaService)
      .useValue(mockDb.prisma)
      .overrideProvider(SupabaseService)
      .useValue(supabaseStub)
      .compile();

    app = apiMod.createNestApplication({ rawBody: true });
    configureApp(app);
    const gatewayRegistry = app.get(PaymentGatewayRegistry);
    gatewayRegistry.register(razorpayAdapter);
    gatewayRegistry.register(stripeAdapter);
    await app.init();

    const workerMod = await Test.createTestingModule({
      imports: [WorkerAppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(configStub)
      .overrideProvider(PrismaService)
      .useValue(mockDb.prisma)
      .overrideProvider(DemoPaymentGatewayService)
      .useValue(new DemoPaymentGatewayService())
      .compile();

    workerApp = workerMod.createNestApplication({ rawBody: true });
    configureApp(workerApp);
    await workerApp.init();
  });

  beforeEach(() => {
    mockDb.reset();
  });

  afterAll(async () => {
    await Promise.all([app?.close(), workerApp?.close()]);
  });

  it('rejects bad webhook signatures, verifies rawBody HMAC capture, replays idempotently, and handles merchant partial refund + admin observability', async () => {
    // 1. Initiate Razorpay payment -> remains pending without verified webhook capture
    const initRes = await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        orderId: ORDER_ID,
        provider: 'razorpay',
        idempotencyKey: 'e2e-pay-1',
        amount: 100,
        currency: 'INR',
      })
      .expect(201);

    const paymentId = initRes.body.data.payment.id as string;
    expect(initRes.body.data.payment.status).toBe(PaymentStatus.pending);

    // 2. Tampered signature / modified raw body bytes rejected with 401
    const rawCapture = Buffer.from(
      JSON.stringify({
        event_id: 'evt_e2e_cap_1',
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_e2e_rzp_1', amount: 10000, currency: 'INR' } } },
      }),
    );
    const validSig = createHmac('sha256', 'e2e_rzp_secret_123').update(rawCapture).digest('hex');

    await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      // Extra space alters rawBody bytes -> HMAC MUST fail!
      .send(`${rawCapture.toString('utf8')} `)
      .expect(401);

    // 3. Exact raw bytes + valid signature accepted -> payment captured (paid)
    const capRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      .send(rawCapture.toString('utf8'))
      .expect(200);
    expect(capRes.body.data.outcome).toBe('captured');
    expect(mockDb.state.payments.get(paymentId)?.['status']).toBe(PaymentStatus.paid);

    // 4. Duplicate webhook returns 200 duplicate_ignored idempotently
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      .send(rawCapture.toString('utf8'))
      .expect(200);
    expect(dupRes.body.data.duplicate).toBe(true);

    // 5. Merchant initiates partial refund (40 INR); customer attempt is forbidden (403)
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_ID}/orders/${ORDER_ID}/refunds`)
      .set('Authorization', 'Bearer cust-tok')
      .send({ amount: 40, idempotencyKey: 'e2e-rfd-forbid' })
      .expect(403);

    const rfdRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_ID}/orders/${ORDER_ID}/refunds`)
      .set('Authorization', 'Bearer merch-tok')
      .send({ paymentId, amount: 40, idempotencyKey: 'e2e-rfd-part-1' })
      .expect(201);
    expect(rfdRes.body.data.refund.status).toBe(RefundStatus.pending);

    // 6. Admin observability & reconciliation require super_admin
    await request(app.getHttpServer())
      .get('/api/v1/admin/payments/observability')
      .set('Authorization', 'Bearer cust-tok')
      .expect(403);

    const obsRes = await request(app.getHttpServer())
      .get('/api/v1/admin/payments/observability')
      .set('Authorization', 'Bearer admin-tok')
      .expect(200);
    expect(obsRes.body.data.metrics.paymentsCaptured).toBe(1);
    expect(obsRes.body.data.metrics.webhooksDuplicated).toBe(1);

    // 7. WorkerAppModule remains strictly isolated from public/merchant routes
    await request(workerApp.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .send('{}')
      .expect(404);
  });

  it('rejects amount mismatch on signed webhook cleanly with 409', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        orderId: ORDER_ID,
        provider: 'razorpay',
        idempotencyKey: 'e2e-pay-mismatch',
        amount: 100,
        currency: 'INR',
      })
      .expect(201);

    const badAmountBody = Buffer.from(
      JSON.stringify({
        event_id: 'evt_e2e_amt_bad',
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_e2e_rzp_1', amount: 5000, currency: 'INR' } } },
      }),
    );
    const sig = createHmac('sha256', 'e2e_rzp_secret_123').update(badAmountBody).digest('hex');

    const res = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig)
      .send(badAmountBody.toString('utf8'))
      .expect(409);

    expect(res.body.error.code).toBe(ERROR_CODES.PAYMENT_AMOUNT_MISMATCH);
  });

  it('blocks payment initiation IDOR over HTTP for normal and demo payments while permitting owner demo payments', async () => {
    // 1. User B cannot initiate razorpay payment on User A's session (even probing wrong amount)
    const idorSessionRes = await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust2-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        orderId: ORDER_ID,
        provider: 'razorpay',
        idempotencyKey: 'e2e-idor-sess-1',
        amount: 999,
        currency: 'USD',
      })
      .expect(404);
    expect(idorSessionRes.body.error.code).toBe(ERROR_CODES.NOT_FOUND);
    expect(mockDb.state.payments.size).toBe(0);

    // 2. User B cannot pass User B's own session combined with User A's orderId
    const idorOrderRes = await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust2-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: OTHER_SESSION_ID,
        orderId: ORDER_ID,
        provider: 'razorpay',
        idempotencyKey: 'e2e-idor-ord-1',
        amount: 100,
        currency: 'INR',
      })
      .expect(404);
    expect(idorOrderRes.body.error.code).toBe(ERROR_CODES.NOT_FOUND);
    expect(mockDb.state.payments.size).toBe(0);

    // 3. User B cannot hijack demo payment mode against User A's session
    await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust2-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        provider: 'demo',
        demoOutcome: 'successful',
        idempotencyKey: 'e2e-idor-demo-1',
        amount: 100,
        currency: 'INR',
      })
      .expect(404);
    expect(mockDb.state.payments.size).toBe(0);

    // 4. User A initiates demo payment cleanly on User A's own session, and User B cannot replay it
    const ownerDemoRes = await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        provider: 'demo',
        demoOutcome: 'successful',
        idempotencyKey: 'e2e-owner-demo-ok',
        amount: 100,
        currency: 'INR',
      })
      .expect(201);
    expect(ownerDemoRes.body.data.payment.status).toBe(PaymentStatus.paid);
    expect(ownerDemoRes.body.data.payment.verifiedCaptureSource).toBe('demo_simulated');

    await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust2-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        provider: 'demo',
        demoOutcome: 'successful',
        idempotencyKey: 'e2e-owner-demo-ok',
        amount: 100,
        currency: 'INR',
      })
      .expect(404);
  });

  it('rejects expired and cancelled checkout sessions over HTTP, blocks duplicate active initiation, and allows retry after failed attempt', async () => {
    // 1. Expired checkout session rejected cleanly with 409 CHECKOUT_EXPIRED
    mockDb.state.checkoutSessions.set(SESSION_ID, {
      id: SESSION_ID,
      storeId: STORE_ID,
      userId: CUSTOMER_ID,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(Date.now() - 10_000),
      grandTotal: 100,
      currency: 'INR',
    });
    const expRes = await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        orderId: ORDER_ID,
        provider: 'razorpay',
        idempotencyKey: 'e2e-expired-1',
        amount: 100,
        currency: 'INR',
      })
      .expect(409);
    expect(expRes.body.error.code).toBe(ERROR_CODES.CHECKOUT_EXPIRED);

    // 2. Cancelled checkout session rejected with 409 INVALID_CHECKOUT_STATE
    mockDb.state.checkoutSessions.set(SESSION_ID, {
      id: SESSION_ID,
      storeId: STORE_ID,
      userId: CUSTOMER_ID,
      status: CheckoutSessionStatus.cancelled,
      expiresAt: new Date(Date.now() + 3_600_000),
      grandTotal: 100,
      currency: 'INR',
    });
    const cancRes = await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        orderId: ORDER_ID,
        provider: 'razorpay',
        idempotencyKey: 'e2e-cancelled-1',
        amount: 100,
        currency: 'INR',
      })
      .expect(409);
    expect(cancRes.body.error.code).toBe(ERROR_CODES.INVALID_CHECKOUT_STATE);

    // 3. Re-open valid session: failed demo payment unblocks subsequent retry with new idempotencyKey
    mockDb.state.checkoutSessions.set(SESSION_ID, {
      id: SESSION_ID,
      storeId: STORE_ID,
      userId: CUSTOMER_ID,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(Date.now() + 3_600_000),
      grandTotal: 100,
      currency: 'INR',
    });

    await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        orderId: ORDER_ID,
        provider: 'demo',
        demoOutcome: 'failed',
        idempotencyKey: 'e2e-fail-first',
        amount: 100,
        currency: 'INR',
      })
      .expect(400);

    // Retry with new key succeeds, then second different key is blocked while active pending exists
    await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        orderId: ORDER_ID,
        provider: 'razorpay',
        idempotencyKey: 'e2e-retry-rzp',
        amount: 100,
        currency: 'INR',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        orderId: ORDER_ID,
        provider: 'razorpay',
        idempotencyKey: 'e2e-dup-different-key',
        amount: 100,
        currency: 'INR',
      })
      .expect(409);
  });

  it('H-3 HTTP E2E: handles Stripe charge.refunded partial refunds, refund statuses, out-of-order protection, KWD/JPY exponents, and Razorpay forged-header replay blocking', async () => {
    const signStripe = (raw: Buffer, ts = Math.floor(Date.now() / 1000)) => {
      const mac = createHmac('sha256', 'e2e_whsec_stripe_123')
        .update(`${ts}.${raw.toString('utf8')}`)
        .digest('hex');
      return `t=${ts},v1=${mac}`;
    };

    // 1. Initiate Stripe INR payment and capture via verified webhook
    const initStripe = await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        orderId: ORDER_ID,
        provider: 'stripe',
        idempotencyKey: 'e2e-h3-stripe-1',
        amount: 100,
        currency: 'INR',
      })
      .expect(201);
    const stripePaymentId = initStripe.body.data.payment.id as string;

    const rawStripeCap = Buffer.from(
      JSON.stringify({
        id: 'evt_e2e_stripe_cap_1',
        type: 'payment_intent.succeeded',
        created: Math.floor(Date.now() / 1000),
        data: { object: { id: 'pi_e2e_inr', amount_received: 10000, currency: 'inr' } },
      }),
    );
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', signStripe(rawStripeCap))
      .send(rawStripeCap.toString('utf8'))
      .expect(200);
    expect(mockDb.state.payments.get(stripePaymentId)?.['status']).toBe(PaymentStatus.paid);

    // Seed two Stripe partial refunds (30 + 40 INR) pending settlement
    const rfd1Id = randomUUID();
    const rfd2Id = randomUUID();
    mockDb.state.refunds.set(rfd1Id, {
      id: rfd1Id,
      storeId: STORE_ID,
      orderId: ORDER_ID,
      checkoutSessionId: SESSION_ID,
      paymentId: stripePaymentId,
      provider: 'stripe',
      providerRefundId: 're_e2e_1',
      idempotencyKey: 'e2e-h3-rfd-1',
      providerAttemptState: 'queued',
      amount: 30,
      currency: 'INR',
      status: RefundStatus.pending,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    mockDb.state.refunds.set(rfd2Id, {
      id: rfd2Id,
      storeId: STORE_ID,
      orderId: ORDER_ID,
      checkoutSessionId: SESSION_ID,
      paymentId: stripePaymentId,
      provider: 'stripe',
      providerRefundId: 're_e2e_2',
      idempotencyKey: 'e2e-h3-rfd-2',
      providerAttemptState: 'queued',
      amount: 40,
      currency: 'INR',
      status: RefundStatus.pending,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // refund.updated(pending) stays pending
    const rawRfdPending = Buffer.from(
      JSON.stringify({
        id: 'evt_e2e_rfd_pending',
        type: 'refund.updated',
        created: Math.floor(Date.now() / 1000),
        data: {
          object: {
            id: 're_e2e_1',
            payment_intent: 'pi_e2e_inr',
            amount: 3000,
            currency: 'inr',
            status: 'pending',
          },
        },
      }),
    );
    const pendHttp = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', signStripe(rawRfdPending))
      .send(rawRfdPending.toString('utf8'))
      .expect(200);
    expect(pendHttp.body.data.outcome).toBe('refund_pending');
    expect(mockDb.state.refunds.get(rfd1Id)?.['status']).toBe(RefundStatus.pending);

    // charge.refunded settles both partial refunds without marking whole 100 INR payment refunded
    const rawChargeRefunded = Buffer.from(
      JSON.stringify({
        id: 'evt_e2e_charge_rfd_multi',
        type: 'charge.refunded',
        created: Math.floor(Date.now() / 1000) + 5,
        data: {
          object: {
            id: 'ch_e2e_1',
            payment_intent: 'pi_e2e_inr',
            amount: 10000,
            amount_refunded: 7000,
            currency: 'inr',
            refunded: false,
            refunds: {
              data: [
                {
                  id: 're_e2e_1',
                  amount: 3000,
                  currency: 'inr',
                  status: 'succeeded',
                  created: Math.floor(Date.now() / 1000) + 1,
                },
                {
                  id: 're_e2e_2',
                  amount: 4000,
                  currency: 'inr',
                  status: 'succeeded',
                  created: Math.floor(Date.now() / 1000) + 5,
                },
              ],
            },
          },
        },
      }),
    );
    const chHttp = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', signStripe(rawChargeRefunded))
      .send(rawChargeRefunded.toString('utf8'))
      .expect(200);
    expect(chHttp.body.data.outcome).toBe('refund_succeeded');
    expect(mockDb.state.refunds.get(rfd1Id)?.['status']).toBe(RefundStatus.succeeded);
    expect(mockDb.state.refunds.get(rfd2Id)?.['status']).toBe(RefundStatus.succeeded);
    expect(mockDb.state.payments.get(stripePaymentId)?.['status']).toBe(
      PaymentStatus.partially_refunded,
    );

    // Late refund.failed out-of-order ignored
    const rawLateFail = Buffer.from(
      JSON.stringify({
        id: 'evt_e2e_late_fail',
        type: 'refund.failed',
        created: Math.floor(Date.now() / 1000) + 10,
        data: {
          object: {
            id: 're_e2e_1',
            payment_intent: 'pi_e2e_inr',
            amount: 3000,
            currency: 'inr',
            status: 'failed',
          },
        },
      }),
    );
    const oooHttp = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', signStripe(rawLateFail))
      .send(rawLateFail.toString('utf8'))
      .expect(200);
    expect(oooHttp.body.data.outcome).toBe('out_of_order_ignored');
    expect(mockDb.state.refunds.get(rfd1Id)?.['status']).toBe(RefundStatus.succeeded);

    // 2. KWD (3-decimal) HTTP webhook capture
    const kwdSess = randomUUID();
    const kwdOrder = randomUUID();
    mockDb.state.checkoutSessions.set(kwdSess, {
      id: kwdSess,
      storeId: STORE_ID,
      userId: CUSTOMER_ID,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(Date.now() + 3_600_000),
      grandTotal: 10.125,
      currency: 'KWD',
    });
    mockDb.state.orders.set(kwdOrder, {
      id: kwdOrder,
      storeId: STORE_ID,
      userId: CUSTOMER_ID,
      checkoutSessionId: kwdSess,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.pending,
      grandTotal: 10.125,
      currency: 'KWD',
    });
    const kwdInit = await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: kwdSess,
        orderId: kwdOrder,
        provider: 'stripe',
        idempotencyKey: 'e2e-h3-kwd-1',
        amount: 10.125,
        currency: 'KWD',
      })
      .expect(201);
    const rawKwdCap = Buffer.from(
      JSON.stringify({
        id: 'evt_e2e_kwd_cap',
        type: 'payment_intent.succeeded',
        created: Math.floor(Date.now() / 1000),
        data: { object: { id: 'pi_e2e_kwd', amount_received: 10125, currency: 'kwd' } },
      }),
    );
    const kwdCapRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', signStripe(rawKwdCap))
      .send(rawKwdCap.toString('utf8'))
      .expect(200);
    expect(kwdCapRes.body.data.outcome).toBe('captured');
    expect(
      mockDb.state.payments.get(kwdInit.body.data.payment.id)?.['verifiedCapturedAmount'],
    ).toBe(10.125);

    // 3. Razorpay forged x-razorpay-event-id header cannot bypass replay protection
    const rzpSess = randomUUID();
    const rzpOrder = randomUUID();
    mockDb.state.checkoutSessions.set(rzpSess, {
      id: rzpSess,
      storeId: STORE_ID,
      userId: CUSTOMER_ID,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(Date.now() + 3_600_000),
      grandTotal: 100,
      currency: 'INR',
    });
    mockDb.state.orders.set(rzpOrder, {
      id: rzpOrder,
      storeId: STORE_ID,
      userId: CUSTOMER_ID,
      checkoutSessionId: rzpSess,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.pending,
      grandTotal: 100,
      currency: 'INR',
    });
    await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: rzpSess,
        orderId: rzpOrder,
        provider: 'razorpay',
        idempotencyKey: 'e2e-h3-rzp-hdr',
        amount: 100,
        currency: 'INR',
      })
      .expect(201);

    const rawRzpNoId = Buffer.from(
      JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: { entity: { id: 'pay_e2e_rzp_1', amount: 10000, currency: 'INR' } },
        },
      }),
    );
    const rzpSig = createHmac('sha256', 'e2e_rzp_secret_123').update(rawRzpNoId).digest('hex');

    const firstRzp = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', rzpSig)
      .set('x-razorpay-event-id', 'forged-http-evt-1')
      .send(rawRzpNoId.toString('utf8'))
      .expect(200);
    expect(firstRzp.body.data.duplicate).toBe(false);
    expect(firstRzp.body.data.outcome).toBe('captured');
    expect(firstRzp.body.data.eventId).toMatch(/^rzp_sha256_/);

    const replayRzp = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', rzpSig)
      .set('x-razorpay-event-id', 'forged-http-evt-2')
      .send(rawRzpNoId.toString('utf8'))
      .expect(200);
    expect(replayRzp.body.data.duplicate).toBe(true);
    expect(replayRzp.body.data.outcome).toBe('duplicate_ignored');

    // 4. JPY (0-decimal) HTTP webhook capture and missing/invalid rawBody rejection
    const jpySess = randomUUID();
    const jpyOrder = randomUUID();
    mockDb.state.checkoutSessions.set(jpySess, {
      id: jpySess,
      storeId: STORE_ID,
      userId: CUSTOMER_ID,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(Date.now() + 3_600_000),
      grandTotal: 1500,
      currency: 'JPY',
    });
    mockDb.state.orders.set(jpyOrder, {
      id: jpyOrder,
      storeId: STORE_ID,
      userId: CUSTOMER_ID,
      checkoutSessionId: jpySess,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.pending,
      grandTotal: 1500,
      currency: 'JPY',
    });
    const jpyInit = await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: jpySess,
        orderId: jpyOrder,
        provider: 'stripe',
        idempotencyKey: 'e2e-h3-jpy-1',
        amount: 1500,
        currency: 'JPY',
      })
      .expect(201);
    const rawJpyCap = Buffer.from(
      JSON.stringify({
        id: 'evt_e2e_jpy_cap',
        type: 'payment_intent.succeeded',
        created: Math.floor(Date.now() / 1000),
        data: { object: { id: 'pi_e2e_jpy', amount_received: 1500, currency: 'jpy' } },
      }),
    );
    const jpyCapRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', signStripe(rawJpyCap))
      .send(rawJpyCap.toString('utf8'))
      .expect(200);
    expect(jpyCapRes.body.data.outcome).toBe('captured');
    expect(
      mockDb.state.payments.get(jpyInit.body.data.payment.id)?.['verifiedCapturedAmount'],
    ).toBe(1500);

    await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', rzpSig)
      .send('')
      .expect(400);
  });

  it('H-4 HTTP E2E: queues unmatched webhooks, recovers or dead-letters via worker, supports admin replay, and deduplicates mismatch PaymentEvents', async () => {
    const signRzp = (raw: Buffer) =>
      createHmac('sha256', 'e2e_rzp_secret_123').update(raw).digest('hex');

    // 1. Webhook arrives BEFORE payment exists -> 200 with durable unmatched_pending state
    const rawEarlyWh = Buffer.from(
      JSON.stringify({
        event_id: 'evt_e2e_h4_early_1',
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_e2e_rzp_1', amount: 10000, currency: 'INR' } } },
      }),
    );
    const earlyRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signRzp(rawEarlyWh))
      .send(rawEarlyWh.toString('utf8'))
      .expect(200);
    expect(earlyRes.body.data.outcome).toBe('unmatched_entity_pending');
    expect(earlyRes.body.data.webhookStatus).toBe('unmatched_pending');
    const webhookEventId = earlyRes.body.data.webhookEventId as string;

    // Admin observability & issues endpoint expose the pending webhook issue cleanly
    const issuesRes = await request(app.getHttpServer())
      .get('/api/v1/admin/payments/webhooks/issues?status=unmatched_pending')
      .set('Authorization', 'Bearer admin-tok')
      .expect(200);
    expect(
      issuesRes.body.data.issues.some((item: { id: string }) => item.id === webhookEventId),
    ).toBe(true);

    // 2. Exhaust recovery retries via worker endpoint -> moves to dead_lettered
    await request(workerApp.getHttpServer())
      .post('/api/v1/internal/worker/webhooks/recover')
      .set('x-worker-caller', 'cloud_scheduler')
      .expect(200);
    await new Promise((resolve) => setTimeout(resolve, 60));
    const dlqWorkerRes = await request(workerApp.getHttpServer())
      .post('/api/v1/internal/worker/webhooks/recover')
      .set('x-worker-caller', 'cloud_scheduler')
      .expect(200);
    expect(dlqWorkerRes.body.data.deadLettered).toBe(1);

    const dlqListRes = await request(app.getHttpServer())
      .get('/api/v1/admin/payments/webhooks/dead-letters')
      .set('Authorization', 'Bearer admin-tok')
      .expect(200);
    expect(dlqListRes.body.data.items).toHaveLength(1);
    expect(dlqListRes.body.data.items[0].status).toBe('dead_lettered');

    // 3. Payment is initiated; admin replays dead-lettered webhook -> payment captured & order confirmed
    const initLate = await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: SESSION_ID,
        orderId: ORDER_ID,
        provider: 'razorpay',
        idempotencyKey: 'e2e-h4-late-pay',
        amount: 100,
        currency: 'INR',
      })
      .expect(201);
    const latePayId = initLate.body.data.payment.id as string;

    const replayHttp = await request(app.getHttpServer())
      .post(`/api/v1/admin/payments/webhooks/${webhookEventId}/replay`)
      .set('Authorization', 'Bearer admin-tok')
      .expect(200);
    expect(replayHttp.body.data.replayed).toBe(true);
    expect(replayHttp.body.data.webhookStatus).toBe('processed');
    expect(replayHttp.body.data.processingOutcome).toBe('captured');
    expect(mockDb.state.payments.get(latePayId)?.['status']).toBe(PaymentStatus.paid);
    expect(mockDb.state.orders.get(ORDER_ID)?.['status']).toBe(OrderStatus.confirmed);

    // 4. Permanent mismatch on second order/payment: first returns 409 & records 1 PaymentEvent;
    //    duplicate retry returns 200 rejected without creating duplicate PaymentEvents
    const sess2 = randomUUID();
    const ord2 = randomUUID();
    mockDb.state.checkoutSessions.set(sess2, {
      id: sess2,
      storeId: STORE_ID,
      userId: CUSTOMER_ID,
      status: CheckoutSessionStatus.open,
      expiresAt: new Date(Date.now() + 3_600_000),
      grandTotal: 100,
      currency: 'INR',
    });
    mockDb.state.orders.set(ord2, {
      id: ord2,
      storeId: STORE_ID,
      userId: CUSTOMER_ID,
      checkoutSessionId: sess2,
      status: OrderStatus.pending,
      paymentStatus: PaymentStatus.pending,
      grandTotal: 100,
      currency: 'INR',
    });
    await request(app.getHttpServer())
      .post('/api/v1/payments/initiate')
      .set('Authorization', 'Bearer cust-tok')
      .send({
        storeId: STORE_ID,
        checkoutSessionId: sess2,
        orderId: ord2,
        provider: 'razorpay',
        idempotencyKey: 'e2e-h4-mismatch-pay',
        amount: 100,
        currency: 'INR',
      })
      .expect(201);

    const rawMismatch = Buffer.from(
      JSON.stringify({
        event_id: 'evt_e2e_h4_mismatch_1',
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_e2e_rzp_1', amount: 5000, currency: 'INR' } } },
      }),
    );
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signRzp(rawMismatch))
      .send(rawMismatch.toString('utf8'))
      .expect(409);

    const retryMismatch = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signRzp(rawMismatch))
      .send(rawMismatch.toString('utf8'))
      .expect(200);
    expect(retryMismatch.body.data.duplicate).toBe(true);
    expect(retryMismatch.body.data.accepted).toBe(false);
    expect(retryMismatch.body.data.webhookStatus).toBe('rejected');
    expect(retryMismatch.body.data.processingOutcome).toBe('amount_mismatch');
    expect(
      mockDb.state.paymentEvents.filter((e) => e['providerEventId'] === 'evt_e2e_h4_mismatch_1'),
    ).toHaveLength(1);
  });
});
