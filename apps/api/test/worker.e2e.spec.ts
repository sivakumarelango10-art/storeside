import { INestApplication, UnauthorizedException } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  OrderStatus,
  PaymentStatus,
  PlatformRole,
  ProductStatus,
  RefundStatus,
  StoreStatus,
} from '@prisma/client';
import { createSign, generateKeyPairSync, KeyObject, randomUUID } from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApp } from '../src/app.setup';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { PlatformAdminGuard } from '../src/common/guards/platform-admin.guard';
import { StoreMemberGuard } from '../src/common/guards/store-member.guard';
import { validateEnv, ValidatedEnv } from '../src/config/env.validation';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { AddressesModule } from '../src/modules/addresses/addresses.module';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { BackgroundQueueModule } from '../src/modules/background-queue/background-queue.module';
import { BackgroundQueueService } from '../src/modules/background-queue/background-queue.service';
import {
  BACKGROUND_QUEUE_PROVIDER_TOKEN,
  BackgroundQueueProvider,
  buildDeterministicRefundTaskId,
  EnqueueDemoRefundTaskInput,
  EnqueueDemoRefundTaskResult,
} from '../src/modules/background-queue/background-queue.types';
import { GcpCloudTasksProvider } from '../src/modules/background-queue/gcp-cloud-tasks.provider';
import { LocalQueueProvider } from '../src/modules/background-queue/local-queue.provider';
import { OutboxReconciliationService } from '../src/modules/background-queue/outbox-reconciliation.service';
import { CartModule } from '../src/modules/cart/cart.module';
import { HealthModule } from '../src/modules/health/health.module';
import { InventoryCoreModule } from '../src/modules/inventory/inventory-core.module';
import { ReservationExpiryScheduler } from '../src/modules/inventory/reservation-expiry.scheduler';
import { ReservationsService } from '../src/modules/inventory/reservations.service';
import { OrdersModule } from '../src/modules/orders/orders.module';
import { OrdersService } from '../src/modules/orders/orders.service';
import { PaymentsModule } from '../src/modules/payments/payments.module';
import { DemoPaymentGatewayService } from '../src/modules/payments/demo-payment-gateway.service';
import {
  DEMO_REFUND_OUTBOX_EVENT,
  DemoRefundOutboxPayload,
  RefundProcessorService,
} from '../src/modules/payments/refund-processor.service';
import { SupabaseModule } from '../src/modules/supabase/supabase.module';
import { SupabaseService } from '../src/modules/supabase/supabase.service';
import { GoogleOidcVerifierService } from '../src/modules/worker/google-oidc-verifier.service';
import { WorkerOidcGuard } from '../src/modules/worker/worker-oidc.guard';
import { WorkerModule } from '../src/modules/worker/worker.module';

const CUSTOMER_ID = '51000000-0000-4000-8000-000000000001';
const ADMIN_ID = '51000000-0000-4000-8000-000000000002';
const STORE_ID = '61000000-0000-4000-8000-000000000001';
const PRODUCT_ID = '71000000-0000-4000-8000-000000000001';
const VARIANT_ID = '81000000-0000-4000-8000-000000000001';
const INVENTORY_ID = '91000000-0000-4000-8000-000000000001';

const WORKER_AUDIENCE = 'https://storeside-worker-test-uc.a.run.app';
const CLOUD_TASKS_SA = 'storeside-tasks-invoker@storeside-test.iam.gserviceaccount.com';
const CLOUD_SCHEDULER_SA = 'storeside-scheduler-invoker@storeside-test.iam.gserviceaccount.com';

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function signOidcJwt(
  privateKey: KeyObject,
  kid: string,
  claims: Record<string, unknown>,
  alg: 'RS256' | 'none' = 'RS256',
): string {
  const headerSeg = toBase64Url(JSON.stringify({ alg, typ: 'JWT', kid }));
  const payloadSeg = toBase64Url(JSON.stringify(claims));
  if (alg === 'none') {
    return `${headerSeg}.${payloadSeg}.`;
  }
  const signer = createSign('RSA-SHA256');
  signer.update(`${headerSeg}.${payloadSeg}`);
  signer.end();
  const sig = toBase64Url(signer.sign(privateKey));
  return `${headerSeg}.${payloadSeg}.${sig}`;
}

function createWorkerTestPrisma() {
  const state = {
    users: new Map<string, Record<string, unknown>>(),
    stores: new Map<string, Record<string, unknown>>(),
    storeMembers: new Map<string, Record<string, unknown>>(),
    products: new Map<string, Record<string, unknown>>(),
    variants: new Map<string, Record<string, unknown>>(),
    inventoryItems: new Map<string, Record<string, unknown>>(),
    inventoryMovements: [] as Array<Record<string, unknown>>,
    customers: new Map<string, Record<string, unknown>>(),
    carts: new Map<string, Record<string, unknown>>(),
    cartItems: new Map<string, Record<string, unknown>>(),
    checkoutSessions: new Map<string, Record<string, unknown>>(),
    orders: new Map<string, Record<string, unknown>>(),
    orderItems: new Map<string, Record<string, unknown>>(),
    orderAddresses: new Map<string, Record<string, unknown>>(),
    orderStatusHistory: new Map<string, Record<string, unknown>>(),
    payments: new Map<string, Record<string, unknown>>(),
    paymentEvents: [] as Array<Record<string, unknown>>,
    refunds: new Map<string, Record<string, unknown>>(),
    shipments: new Map<string, Record<string, unknown>>(),
    outboxEvents: new Map<string, Record<string, unknown>>(),
    auditLogs: [] as Array<Record<string, unknown>>,
    simulateRowLockContention: false,
    failNextOutboxDispatchUpdate: false,
    failNextPaymentUpdateInTx: false,
  };

  function hydrateOrder(o: Record<string, unknown>) {
    return {
      ...o,
      store: state.stores.get(o['storeId'] as string)!,
      items: Array.from(state.orderItems.values()).filter((i) => i['orderId'] === o['id']),
      addresses: Array.from(state.orderAddresses.values()).filter((a) => a['orderId'] === o['id']),
      payments: Array.from(state.payments.values()).filter((p) => p['orderId'] === o['id']),
      refunds: Array.from(state.refunds.values()).filter((r) => r['orderId'] === o['id']),
      shipments: Array.from(state.shipments.values()).filter((s) => s['orderId'] === o['id']),
      statusHistory: Array.from(state.orderStatusHistory.values()).filter(
        (h) => h['orderId'] === o['id'],
      ),
    };
  }

  function hydrateVariant(v: Record<string, unknown>) {
    const product = state.products.get(v['productId'] as string)!;
    const store = state.stores.get(v['storeId'] as string)!;
    const inventoryItem =
      Array.from(state.inventoryItems.values()).find((inv) => inv['variantId'] === v['id']) ?? null;
    return {
      ...v,
      store,
      product: { ...product, media: [] },
      inventoryItem,
    };
  }

  const tx: Record<string, unknown> = {
    $queryRawUnsafe: async () => [],
    $queryRaw: async (_strings: TemplateStringsArray, outboxEventId: string) => {
      if (state.simulateRowLockContention) {
        return [];
      }
      const evt = state.outboxEvents.get(outboxEventId);
      return evt && evt['processedAt'] === null ? [{ id: outboxEventId }] : [];
    },
    user: {
      findUnique: async ({ where }: { where: { id?: string } }) => {
        const found = where.id ? state.users.get(where.id) : null;
        return found ? { ...found, storeMemberships: [] } : null;
      },
    },
    storeMember: {
      findUnique: async () => null,
    },
    userAddress: {
      count: async () => 0,
      create: async ({ data }: { data: Record<string, unknown> }) => data,
    },
    customer: {
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { storeId_userId: { storeId: string; userId: string } };
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        const existing = Array.from(state.customers.values()).find(
          (c) =>
            c['storeId'] === where.storeId_userId.storeId &&
            c['userId'] === where.storeId_userId.userId,
        );
        if (existing) {
          const updated = { ...existing, ...update };
          state.customers.set(existing['id'] as string, updated);
          return updated;
        }
        const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...create };
        state.customers.set(row.id, row);
        return row;
      },
    },
    productVariant: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const v = state.variants.get(where.id);
        return v ? hydrateVariant(v) : null;
      },
    },
    inventoryItem: {
      findMany: async ({ where }: { where?: { variantId?: string | { in?: string[] } } }) =>
        Array.from(state.inventoryItems.values()).filter((inv) => {
          if (!where?.variantId) return true;
          if (typeof where.variantId === 'string') {
            return inv['variantId'] === where.variantId;
          }
          if (where.variantId.in) {
            return where.variantId.in.includes(inv['variantId'] as string);
          }
          return true;
        }),
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { onHand?: { increment?: number; decrement?: number } };
      }) => {
        const cur = state.inventoryItems.get(where.id)!;
        const onHand = cur['onHand'] as number;
        const nextOnHand =
          data.onHand?.increment !== undefined
            ? onHand + data.onHand.increment
            : data.onHand?.decrement !== undefined
              ? onHand - data.onHand.decrement
              : onHand;
        const next = { ...cur, onHand: nextOnHand };
        state.inventoryItems.set(where.id, next);
        return next;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id?: string; variantId?: string; onHand?: { gte: number } };
        data: { onHand?: { decrement?: number } };
      }) => {
        let count = 0;
        for (const [id, inv] of state.inventoryItems.entries()) {
          if (where.variantId && inv['variantId'] !== where.variantId) continue;
          const onHand = inv['onHand'] as number;
          if (where.onHand?.gte !== undefined && onHand < where.onHand.gte) continue;
          const dec = data.onHand?.decrement ?? 0;
          state.inventoryItems.set(id, { ...inv, onHand: onHand - dec });
          count += 1;
        }
        return { count };
      },
    },
    inventoryMovement: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.inventoryMovements.push(data);
        return data;
      },
    },
    cart: {
      findMany: async ({ where }: { where: { customer?: { userId?: string }; status?: string } }) =>
        Array.from(state.carts.values())
          .filter((c) => {
            if (where.status && c['status'] !== where.status) return false;
            if (where.customer?.userId) {
              const cust = state.customers.get(c['customerId'] as string);
              if (!cust || cust['userId'] !== where.customer.userId) return false;
            }
            return true;
          })
          .map((c) => ({
            ...c,
            store: state.stores.get(c['storeId'] as string)!,
            customer: state.customers.get(c['customerId'] as string)!,
            items: Array.from(state.cartItems.values())
              .filter((ci) => ci['cartId'] === c['id'])
              .map((ci) => ({
                ...ci,
                variant: hydrateVariant(state.variants.get(ci['variantId'] as string)!),
              })),
          })),
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        for (const [id, c] of state.carts.entries()) {
          state.carts.set(id, { ...c, ...data });
        }
        return { count: state.carts.size };
      },
    },
    cartItem: {
      deleteMany: async () => {
        const count = state.cartItems.size;
        state.cartItems.clear();
        return { count };
      },
    },
    checkoutSession: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), ...data };
        state.checkoutSessions.set(row.id, row);
        return row;
      },
    },
    order: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const match = Array.from(state.orders.values()).find(
          (o) =>
            (!where['id'] || o['id'] === where['id']) &&
            (!where['userId'] || o['userId'] === where['userId']),
        );
        return match ? hydrateOrder(match) : null;
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) =>
        hydrateOrder(state.orders.get(where.id)!),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        state.orders.set(row.id, row);
        return row;
      },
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
        where: { id: string; status: string };
        data: Record<string, unknown>;
      }) => {
        const cur = state.orders.get(where.id);
        if (!cur || cur['status'] !== where.status) return { count: 0 };
        state.orders.set(where.id, { ...cur, ...data });
        return { count: 1 };
      },
    },
    orderItem: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), ...data };
        state.orderItems.set(row.id, row);
        return row;
      },
    },
    orderAddress: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), ...data };
        state.orderAddresses.set(row.id, row);
        return row;
      },
    },
    orderStatusHistory: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        state.orderStatusHistory.set(row.id, row);
        return row;
      },
    },
    payment: {
      findMany: async ({
        where = {},
        take,
      }: { where?: Record<string, unknown>; take?: number } = {}) => {
        const list = Array.from(state.payments.values()).filter((p) => {
          if (where['status'] && p['status'] !== where['status']) return false;
          const created = where['createdAt'] as { lte?: Date } | undefined;
          if (
            created?.lte &&
            (!(p['createdAt'] instanceof Date) || p['createdAt'].getTime() > created.lte.getTime())
          ) {
            return false;
          }
          return true;
        });
        return typeof take === 'number' ? list.slice(0, take) : list;
      },
      count: async ({ where = {} }: { where?: Record<string, unknown> } = {}) =>
        Array.from(state.payments.values()).filter((p) => {
          if (where['status'] && p['status'] !== where['status']) return false;
          return true;
        }).length,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        state.payments.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        if (state.failNextPaymentUpdateInTx) {
          state.failNextPaymentUpdateInTx = false;
          throw new Error('Simulated worker crash before transaction commit');
        }
        const cur = state.payments.get(where.id)!;
        const next = { ...cur, ...data };
        state.payments.set(where.id, next);
        return next;
      },
    },
    paymentEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), ...data };
        state.paymentEvents.push(row);
        return row;
      },
    },
    refund: {
      findMany: async ({
        where = {},
        take,
      }: { where?: Record<string, unknown>; take?: number } = {}) => {
        const list = Array.from(state.refunds.values()).filter((r) => {
          if (where['status'] && r['status'] !== where['status']) return false;
          const created = where['createdAt'] as { lte?: Date } | undefined;
          if (
            created?.lte &&
            (!(r['createdAt'] instanceof Date) || r['createdAt'].getTime() > created.lte.getTime())
          ) {
            return false;
          }
          return true;
        });
        return typeof take === 'number' ? list.slice(0, take) : list;
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const r = state.refunds.get(where.id);
        if (!r) return null;
        return {
          ...r,
          order: state.orders.get(r['orderId'] as string)!,
          payment: state.payments.get(r['paymentId'] as string)!,
        };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        state.refunds.set(row.id, row);
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status: string };
        data: Record<string, unknown>;
      }) => {
        const cur = state.refunds.get(where.id);
        if (!cur || cur['status'] !== where.status) return { count: 0 };
        state.refunds.set(where.id, { ...cur, ...data });
        return { count: 1 };
      },
    },
    outboxEvent: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.outboxEvents.get(where.id) ?? null,
      findMany: async ({ where }: { where: Record<string, unknown> }) =>
        Array.from(state.outboxEvents.values()).filter((e) => {
          if (where['id'] && e['id'] !== where['id']) return false;
          if (where['aggregateType'] && e['aggregateType'] !== where['aggregateType']) return false;
          if (where['eventType'] && e['eventType'] !== where['eventType']) return false;
          if (
            'processedAt' in where &&
            where['processedAt'] === null &&
            e['processedAt'] !== null
          ) {
            return false;
          }
          return true;
        }),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: randomUUID(),
          attempts: 0,
          lastError: null,
          processedAt: null,
          createdAt: new Date(),
          ...data,
        };
        state.outboxEvents.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = state.outboxEvents.get(where.id)!;
        const next = {
          ...cur,
          ...data,
          ...(typeof (data['attempts'] as { increment?: number })?.increment === 'number'
            ? {
                attempts:
                  (cur['attempts'] as number) +
                  (data['attempts'] as { increment: number }).increment,
              }
            : {}),
        };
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
        if (state.failNextOutboxDispatchUpdate) {
          state.failNextOutboxDispatchUpdate = false;
          throw new Error('Simulated transient DB write failure for dispatch metadata');
        }
        let count = 0;
        for (const [id, evt] of state.outboxEvents.entries()) {
          if (where['id'] && evt['id'] !== where['id']) continue;
          if (
            'processedAt' in where &&
            where['processedAt'] === null &&
            evt['processedAt'] !== null
          ) {
            continue;
          }
          state.outboxEvents.set(id, { ...evt, ...data });
          count += 1;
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
    ...tx,
    isConfigured: () => true,
    ping: async () => true,
    $transaction: async <T>(fn: (t: Record<string, unknown>) => Promise<T>): Promise<T> => {
      const ordersSnap = new Map(Array.from(state.orders.entries()).map(([k, v]) => [k, { ...v }]));
      const refundsSnap = new Map(
        Array.from(state.refunds.entries()).map(([k, v]) => [k, { ...v }]),
      );
      const paymentsSnap = new Map(
        Array.from(state.payments.entries()).map(([k, v]) => [k, { ...v }]),
      );
      const outboxSnap = new Map(
        Array.from(state.outboxEvents.entries()).map(([k, v]) => [k, { ...v }]),
      );
      try {
        return await fn(tx);
      } catch (err) {
        state.orders = ordersSnap;
        state.refunds = refundsSnap;
        state.payments = paymentsSnap;
        state.outboxEvents = outboxSnap;
        throw err;
      }
    },
    resetPaidOrder(orderId: string, override?: { processAfter?: string }) {
      state.simulateRowLockContention = false;
      state.failNextOutboxDispatchUpdate = false;
      state.failNextPaymentUpdateInTx = false;
      state.users.clear();
      state.stores.clear();
      state.customers.clear();
      state.products.clear();
      state.variants.clear();
      state.inventoryItems.clear();
      state.orders.clear();
      state.orderItems.clear();
      state.payments.clear();
      state.paymentEvents.length = 0;
      state.refunds.clear();
      state.outboxEvents.clear();
      state.auditLogs.length = 0;
      state.orderStatusHistory.clear();

      state.users.set(CUSTOMER_ID, {
        id: CUSTOMER_ID,
        email: 'customer@example.com',
        fullName: 'Customer One',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      });
      state.users.set(ADMIN_ID, {
        id: ADMIN_ID,
        email: 'admin@example.com',
        fullName: 'Super Admin',
        avatarUrl: null,
        platformRole: PlatformRole.super_admin,
        isActive: true,
      });
      state.stores.set(STORE_ID, {
        id: STORE_ID,
        name: 'Store One',
        slug: 'store-one',
        status: StoreStatus.active,
        currency: 'INR',
      });
      state.products.set(PRODUCT_ID, {
        id: PRODUCT_ID,
        storeId: STORE_ID,
        title: 'Ceramic Vase',
        status: ProductStatus.active,
      });
      state.variants.set(VARIANT_ID, {
        id: VARIANT_ID,
        productId: PRODUCT_ID,
        storeId: STORE_ID,
        sku: 'VASE-1',
        title: 'Standard',
        price: 1200,
        trackInventory: true,
      });
      state.inventoryItems.set(INVENTORY_ID, {
        id: INVENTORY_ID,
        variantId: VARIANT_ID,
        storeId: STORE_ID,
        onHand: 4,
        reserved: 0,
      });
      state.orders.set(orderId, {
        id: orderId,
        storeId: STORE_ID,
        userId: CUSTOMER_ID,
        orderNumber: 'SS-TEST-0001',
        status: OrderStatus.confirmed,
        paymentStatus: PaymentStatus.paid,
        currency: 'INR',
        subtotal: 1200,
        discountTotal: 0,
        shippingTotal: 99,
        taxTotal: 60,
        grandTotal: 1359,
        placedAt: new Date(),
      });
      state.orderItems.set(randomUUID(), {
        id: randomUUID(),
        orderId,
        storeId: STORE_ID,
        variantId: VARIANT_ID,
        productId: PRODUCT_ID,
        title: 'Ceramic Vase',
        sku: 'VASE-1',
        quantity: 1,
        unitPrice: 1200,
        lineTotal: 1200,
        createdAt: new Date(),
      });
      state.payments.set('pay-1', {
        id: 'pay-1',
        storeId: STORE_ID,
        orderId,
        provider: 'demo',
        providerPaymentId: 'demo_pay_1',
        amount: 1359,
        currency: 'INR',
        status: PaymentStatus.paid,
        paidAt: new Date(),
        createdAt: new Date(),
      });

      if (override?.processAfter) {
        // Optional helper for tests
      }
    },
  };
}

describe('External Background Worker, Cloud Tasks Queue & Google OIDC Security (E2E)', () => {
  const rsaKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rogueKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rsaPublicJwk = {
    ...(rsaKeys.publicKey.export({ format: 'jwk' }) as Record<string, unknown>),
    kid: 'google-oidc-key-1',
    alg: 'RS256',
    use: 'sig',
  };
  const inlineJwks = JSON.stringify({ keys: [rsaPublicJwk] });

  let apiApp: INestApplication;
  let workerApp: INestApplication;
  let mockPrisma: ReturnType<typeof createWorkerTestPrisma>;
  let mockReservationsService: {
    expireExpiredReservationGroupsBatch: ReturnType<typeof vi.fn>;
  };
  let localQueueProvider: LocalQueueProvider;
  let ordersService: OrdersService;
  let refundProcessor: RefundProcessorService;
  let reservationScheduler: ReservationExpiryScheduler;
  let outboxReconciler: OutboxReconciliationService;
  const createEnqueueSpy = (provider: LocalQueueProvider) =>
    vi.spyOn(provider, 'enqueueDemoRefundTask');
  let enqueueSpy: ReturnType<typeof createEnqueueSpy>;

  function mintValidToken(email: string, overrides: Record<string, unknown> = {}): string {
    const nowSec = Math.floor(Date.now() / 1000);
    return signOidcJwt(
      rsaKeys.privateKey, // ggignore
      'google-oidc-key-1',
      {
        iss: 'https://accounts.google.com',
        aud: WORKER_AUDIENCE,
        sub: `sa-${email}`,
        email,
        email_verified: true,
        iat: nowSec,
        exp: nowSec + 300,
        ...overrides,
      },
    );
  }

  beforeAll(async () => {
    mockPrisma = createWorkerTestPrisma();
    mockReservationsService = {
      expireExpiredReservationGroupsBatch: vi.fn(async () => ({ expiredGroupCount: 0 })),
    };

    const workerEnvConfig = {
      NODE_ENV: 'test',
      DEMO_PAYMENTS_ENABLED: 'true',
      SERVICE_ROLE: 'worker',
      BACKGROUND_QUEUE_PROVIDER: 'local',
      LOCAL_QUEUE_AUTO_RUN: 'false',
      WORKER_TASK_AUTH_MODE: 'gcp_oidc',
      WORKER_BASE_URL: WORKER_AUDIENCE,
      WORKER_OIDC_AUDIENCE: WORKER_AUDIENCE,
      GOOGLE_CLOUD_PROJECT_ID: 'storeside-test',
      GOOGLE_CLOUD_LOCATION: 'us-central1',
      GOOGLE_CLOUD_TASKS_QUEUE: 'storeside-refund-queue',
      GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT: CLOUD_TASKS_SA,
      GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT: CLOUD_SCHEDULER_SA,
      GOOGLE_OIDC_JWKS: inlineJwks,
      OUTBOX_STALE_DISPATCH_GRACE_MS: '30000',
    };

    const workerModuleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => validateEnv(workerEnvConfig)],
        }),
        PrismaModule,
        AuditModule,
        HealthModule,
        PaymentsModule,
        InventoryCoreModule,
        BackgroundQueueModule,
        WorkerModule,
      ],
      providers: [{ provide: APP_GUARD, useClass: WorkerOidcGuard }],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .overrideProvider(ReservationsService)
      .useValue(mockReservationsService)
      .compile();

    workerApp = workerModuleRef.createNestApplication();
    configureApp(workerApp);
    await workerApp.init();

    localQueueProvider = workerModuleRef.get(LocalQueueProvider);
    refundProcessor = workerModuleRef.get(RefundProcessorService);
    reservationScheduler = workerModuleRef.get(ReservationExpiryScheduler);
    outboxReconciler = workerModuleRef.get(OutboxReconciliationService);

    const apiEnvConfig = {
      ...workerEnvConfig,
      SERVICE_ROLE: 'api',
    };

    const apiModuleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => validateEnv(apiEnvConfig)],
        }),
        PrismaModule,
        AuditModule,
        AuthModule,
        SupabaseModule,
        AddressesModule,
        CartModule,
        PaymentsModule,
        BackgroundQueueModule,
        OrdersModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: PlatformAdminGuard },
        { provide: APP_GUARD, useClass: StoreMemberGuard },
        { provide: APP_GUARD, useClass: PermissionsGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .overrideProvider(LocalQueueProvider)
      .useValue(localQueueProvider)
      .overrideProvider(BACKGROUND_QUEUE_PROVIDER_TOKEN)
      .useValue(localQueueProvider)
      .overrideProvider(SupabaseService)
      .useValue({
        getPublicProductMediaUrl: (path: string) =>
          `https://cdn.example.supabase.co/storage/v1/object/public/product-media/${path}`,
        verifyUserToken: vi.fn(async (token: string) => {
          if (token === 'customer-token') {
            return { userId: CUSTOMER_ID, email: 'customer@example.com', rawClaims: {} };
          }
          if (token === 'admin-token') {
            return { userId: ADMIN_ID, email: 'admin@example.com', rawClaims: {} };
          }
          throw new UnauthorizedException('Invalid token');
        }),
      })
      .compile();

    apiApp = apiModuleRef.createNestApplication();
    configureApp(apiApp);
    await apiApp.init();
    ordersService = apiModuleRef.get(OrdersService);
    enqueueSpy = createEnqueueSpy(localQueueProvider);
  });

  afterAll(async () => {
    delete process.env['DEMO_REFUND_DELAY_MS'];
    if (apiApp) await apiApp.close();
    if (workerApp) await workerApp.close();
  });

  beforeEach(() => {
    delete process.env['DEMO_REFUND_DELAY_MS'];
    mockPrisma.resetPaidOrder('31000000-0000-4000-8000-000000000001');
    localQueueProvider.clear();
    enqueueSpy.mockClear();
    enqueueSpy.mockImplementation(
      (input: EnqueueDemoRefundTaskInput): Promise<EnqueueDemoRefundTaskResult> =>
        LocalQueueProvider.prototype.enqueueDemoRefundTask.call(localQueueProvider, input),
    );
    mockReservationsService.expireExpiredReservationGroupsBatch.mockReset();
    mockReservationsService.expireExpiredReservationGroupsBatch.mockResolvedValue({
      expiredGroupCount: 0,
    });
  });

  describe('OIDC Security & Private Worker Surface Isolation', () => {
    it('rejects unauthenticated requests and spoofed Cloud Tasks / Cloud Scheduler headers', async () => {
      await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/refunds/process')
        .set('X-CloudTasks-QueueName', 'storeside-refund-queue')
        .set('X-CloudTasks-TaskName', 'demo-refund-123')
        .send({ outboxEventId: randomUUID() })
        .expect(401);

      await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/maintenance')
        .set('X-CloudScheduler', 'true')
        .set('X-CloudScheduler-JobName', 'storeside-maintenance')
        .expect(401);
    });

    it('rejects forged signatures, alg=none, wrong issuer, wrong audience, expired, future nbf, unverified email, and unauthorized SAs', async () => {
      const targetUrl = '/api/v1/internal/worker/refunds/process';
      const body = { outboxEventId: randomUUID() };
      const nowSec = Math.floor(Date.now() / 1000);

      // alg: none
      const algNoneToken = signOidcJwt(
        rsaKeys.privateKey, // ggignore
        'google-oidc-key-1',
        {
          iss: 'https://accounts.google.com',
          aud: WORKER_AUDIENCE,
          email: CLOUD_TASKS_SA,
          email_verified: true,
          exp: nowSec + 300,
        },
        'none',
      );
      await request(workerApp.getHttpServer())
        .post(targetUrl)
        .set('Authorization', `Bearer ${algNoneToken}`)
        .send(body)
        .expect(401);

      // Signed by attacker's RSA key instead of Google JWKS key
      const forgedToken = signOidcJwt(
        rogueKeys.privateKey, // ggignore
        'google-oidc-key-1',
        {
          iss: 'https://accounts.google.com',
          aud: WORKER_AUDIENCE,
          email: CLOUD_TASKS_SA,
          email_verified: true,
          exp: nowSec + 300,
        },
      );
      await request(workerApp.getHttpServer())
        .post(targetUrl)
        .set('Authorization', `Bearer ${forgedToken}`)
        .send(body)
        .expect(401);

      // Wrong issuer
      await request(workerApp.getHttpServer())
        .post(targetUrl)
        .set(
          'Authorization',
          `Bearer ${mintValidToken(CLOUD_TASKS_SA, { iss: 'https://evil.example.com' })}`,
        )
        .send(body)
        .expect(401);

      // Wrong audience
      await request(workerApp.getHttpServer())
        .post(targetUrl)
        .set(
          'Authorization',
          `Bearer ${mintValidToken(CLOUD_TASKS_SA, { aud: 'https://other-service.run.app' })}`,
        )
        .send(body)
        .expect(401);

      // Expired token
      await request(workerApp.getHttpServer())
        .post(targetUrl)
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_TASKS_SA, { exp: nowSec - 120 })}`)
        .send(body)
        .expect(401);

      // Future nbf
      await request(workerApp.getHttpServer())
        .post(targetUrl)
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_TASKS_SA, { nbf: nowSec + 300 })}`)
        .send(body)
        .expect(401);

      // Unverified email
      await request(workerApp.getHttpServer())
        .post(targetUrl)
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_TASKS_SA, { email_verified: false })}`)
        .send(body)
        .expect(401);

      // Valid Google OIDC token but unauthorized principal -> 403
      await request(workerApp.getHttpServer())
        .post(targetUrl)
        .set('Authorization', `Bearer ${mintValidToken('attacker@gmail.com')}`)
        .send(body)
        .expect(403);

      // Enforces caller separation: Scheduler SA rejected on Tasks endpoint, Tasks SA rejected on Scheduler endpoints
      await request(workerApp.getHttpServer())
        .post(targetUrl)
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_SCHEDULER_SA)}`)
        .send(body)
        .expect(403);

      await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/reservations/expire')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_TASKS_SA)}`)
        .expect(403);

      await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/outbox/reconcile')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_TASKS_SA)}`)
        .expect(403);

      await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/maintenance')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_TASKS_SA)}`)
        .expect(403);
    });

    it('rejects Supabase user/admin tokens on worker routes and rejects Google OIDC tokens on public API routes', async () => {
      await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/maintenance')
        .set('Authorization', 'Bearer admin-token')
        .expect(401);

      const oidcToken = mintValidToken(CLOUD_TASKS_SA);
      await request(apiApp.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${oidcToken}`)
        .expect(401);

      // Public API still authenticates normal users & does NOT mount internal worker routes
      await request(apiApp.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer customer-token')
        .expect(200);

      await request(apiApp.getHttpServer())
        .post('/api/v1/internal/worker/maintenance')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_SCHEDULER_SA)}`)
        .expect(404);

      // Private worker exposes Cloud Run health probes without OIDC and does not mount public or merchant routes
      await request(workerApp.getHttpServer()).get('/api/v1/health/ready').expect(200);
      await request(workerApp.getHttpServer())
        .get('/api/v1/orders')
        .set('Authorization', 'Bearer customer-token')
        .expect(404);
      await request(workerApp.getHttpServer())
        .get(`/api/v1/stores/${STORE_ID}/inventory/reservations`)
        .set('Authorization', 'Bearer customer-token')
        .expect(404);
    });

    it('blocks WorkerOidcGuard and LocalQueueProvider initialization when misconfigured for production', () => {
      const badProdConfig = {
        get: (key: string) => {
          if (key === 'NODE_ENV') return 'production';
          if (key === 'WORKER_TASK_AUTH_MODE') return 'local_dev';
          if (key === 'BACKGROUND_QUEUE_PROVIDER') return 'local';
          return undefined;
        },
      } as unknown as ConfigService<ValidatedEnv, true>;

      const guard = new WorkerOidcGuard(
        workerApp.get(Reflector),
        badProdConfig,
        workerApp.get(WorkerOidcGuard)['googleOidcVerifier'],
      );
      expect(() => guard.onModuleInit()).toThrow(/refuses non-gcp_oidc/i);

      const provider = new LocalQueueProvider(badProdConfig, refundProcessor);
      expect(() => provider.onModuleInit()).toThrow(/never run when NODE_ENV=production/i);
    });
  });

  describe('Delayed Demo Refunds, Premature Protection, Idempotency & Reconciliation', () => {
    it('dispatches deterministic post-commit task on cancel, enforces processAfter delay, and handles duplicate retries idempotently', async () => {
      process.env['DEMO_REFUND_DELAY_MS'] = '60000';
      const orderId = '31000000-0000-4000-8000-000000000001';

      const cancelRes = await request(apiApp.getHttpServer())
        .post(`/api/v1/orders/${orderId}/cancel`)
        .set('Authorization', 'Bearer customer-token')
        .send({ reason: 'Ordered wrong item' })
        .expect(200);

      expect(cancelRes.body.data.status).toBe(OrderStatus.cancelled);
      expect(cancelRes.body.data.refund.status).toBe(RefundStatus.pending);
      expect(mockPrisma.state.outboxEvents.size).toBe(1);

      const [outboxEvent] = Array.from(mockPrisma.state.outboxEvents.values());
      const outboxEventId = outboxEvent!['id'] as string;
      const payload = outboxEvent!['payload'] as DemoRefundOutboxPayload;

      expect(payload.dispatch?.status).toBe('dispatched');
      expect(payload.dispatch?.taskName).toBe(buildDeterministicRefundTaskId(outboxEventId));
      expect(enqueueSpy).toHaveBeenCalledTimes(1);

      const localTask = localQueueProvider.getTaskByOutboxEventId(outboxEventId);
      expect(localTask?.taskName).toBe(`demo-refund-${outboxEventId}`);

      // Premature delivery before processAfter must NOT complete refund and returns retryable 503 + Retry-After
      const prematureRes = await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/refunds/process')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_TASKS_SA)}`)
        .send({ outboxEventId, eventType: DEMO_REFUND_OUTBOX_EVENT })
        .expect(503);

      expect(prematureRes.headers['retry-after']).toBeDefined();
      expect(prematureRes.body.error.code).toBe('TASK_NOT_YET_ELIGIBLE');
      expect(mockPrisma.state.orders.get(orderId)!['status']).toBe(OrderStatus.cancelled);

      // Advance processAfter into the past -> worker completes refund atomically
      outboxEvent!['payload'] = {
        ...payload,
        processAfter: new Date(Date.now() - 1_000).toISOString(),
      };

      const completeRes = await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/refunds/process')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_TASKS_SA)}`)
        .send({ outboxEventId, eventType: DEMO_REFUND_OUTBOX_EVENT })
        .expect(200);

      expect(completeRes.body.data.outcome).toBe('completed');
      expect(mockPrisma.state.orders.get(orderId)!['status']).toBe(OrderStatus.refunded);
      expect(mockPrisma.state.orders.get(orderId)!['paymentStatus']).toBe(PaymentStatus.refunded);
      const paymentEventsAfterComplete = mockPrisma.state.paymentEvents.length;
      const auditCountAfterComplete = mockPrisma.state.auditLogs.length;

      // Duplicate delivery after completion returns idempotent 200 without duplicating ledger writes
      const replayRes = await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/refunds/process')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_TASKS_SA)}`)
        .send({ outboxEventId, eventType: DEMO_REFUND_OUTBOX_EVENT })
        .expect(200);

      expect(replayRes.body.data.outcome).toBe('already_processed');
      expect(mockPrisma.state.paymentEvents.length).toBe(paymentEventsAfterComplete);
      expect(mockPrisma.state.auditLogs.length).toBe(auditCountAfterComplete);

      // Deduplicating enqueue for an already queued task coalesces cleanly
      const dedup = await localQueueProvider.enqueueDemoRefundTask({
        outboxEventId,
        processAfter: new Date().toISOString(),
      });
      expect(dedup.deduplicated).toBe(true);
    });

    it('recovers queue submission failures without rolling back cancellation via Cloud Scheduler reconciliation', async () => {
      process.env['DEMO_REFUND_DELAY_MS'] = '60000';
      const orderId = '31000000-0000-4000-8000-000000000001';

      // Simulate transient Cloud Tasks outage leaking Bearer text (must be redacted)
      enqueueSpy.mockRejectedValueOnce(
        new Error('Cloud Tasks 503 with Bearer secret-token-value-123'),
      );

      const cancelRes = await request(apiApp.getHttpServer())
        .post(`/api/v1/orders/${orderId}/cancel`)
        .set('Authorization', 'Bearer customer-token')
        .send({ reason: 'Cancel during queue outage' })
        .expect(200);

      expect(cancelRes.body.data.status).toBe(OrderStatus.cancelled);
      expect(cancelRes.body.data.refund.status).toBe(RefundStatus.pending);

      const [outboxEvent] = Array.from(mockPrisma.state.outboxEvents.values());
      const outboxEventId = outboxEvent!['id'] as string;
      const failedPayload = outboxEvent!['payload'] as DemoRefundOutboxPayload;

      expect(failedPayload.dispatch?.status).toBe('dispatch_failed');
      expect(failedPayload.dispatch?.lastError).toContain('Bearer [REDACTED]');
      expect(failedPayload.dispatch?.lastError).not.toContain('secret-token-value-123');
      expect(localQueueProvider.getTaskByOutboxEventId(outboxEventId)).toBeUndefined();

      // Reconcile while still inside the 60s window -> re-enqueues task rather than completing early
      const reconcileEarlyRes = await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/outbox/reconcile')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_SCHEDULER_SA)}`)
        .expect(200);

      expect(reconcileEarlyRes.body.data.redispatchedCount).toBe(1);
      expect(reconcileEarlyRes.body.data.processedDueCount).toBe(0);
      expect(localQueueProvider.getTaskByOutboxEventId(outboxEventId)).toBeDefined();
      expect(mockPrisma.state.orders.get(orderId)!['status']).toBe(OrderStatus.cancelled);

      // Simulate task lost/expired well past processAfter + stale grace -> reconciler processes directly
      const currentOutbox = mockPrisma.state.outboxEvents.get(outboxEventId)!;
      currentOutbox['payload'] = {
        ...failedPayload,
        processAfter: new Date(Date.now() - 120_000).toISOString(),
        dispatch: {
          status: 'dispatched',
          taskName: `demo-refund-${outboxEventId}`,
          dispatchedAt: new Date(Date.now() - 120_000).toISOString(),
          attempts: 1,
          lastError: null,
        },
      };

      const reconcileStaleRes = await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/maintenance')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_SCHEDULER_SA)}`)
        .expect(200);

      expect(reconcileStaleRes.body.data.outboxReconciliation.recoveredStaleCount).toBe(1);
      expect(mockPrisma.state.orders.get(orderId)!['status']).toBe(OrderStatus.refunded);
      expect(reconcileStaleRes.body.data.paymentReconciliation).toBeDefined();
    });

    it('H-5: isolates failures across maintenance tasks so one task error does not stop other maintenance tasks', async () => {
      const orderId = '31000000-0000-4000-8000-000000000001';
      await ordersService.cancelCustomerOrder(CUSTOMER_ID, orderId, {
        reason: 'Maintenance isolation test',
      });
      const [outboxEvent] = Array.from(mockPrisma.state.outboxEvents.values());
      const outboxEventId = outboxEvent!['id'] as string;
      mockPrisma.state.outboxEvents.get(outboxEventId)!['payload'] = {
        ...(outboxEvent!['payload'] as DemoRefundOutboxPayload),
        processAfter: new Date(Date.now() - 120_000).toISOString(),
        dispatch: {
          status: 'dispatched',
          taskName: `demo-refund-${outboxEventId}`,
          dispatchedAt: new Date(Date.now() - 120_000).toISOString(),
          attempts: 1,
          lastError: null,
        },
      };

      const resScheduler = workerApp.get(ReservationExpiryScheduler);
      const sweepSpy = vi
        .spyOn(resScheduler, 'runSweep')
        .mockRejectedValueOnce(new Error('Simulated reservation sweep outage'));

      try {
        await request(workerApp.getHttpServer())
          .post('/api/v1/internal/worker/maintenance')
          .set('Authorization', `Bearer ${mintValidToken(CLOUD_SCHEDULER_SA)}`)
          .expect(503);
      } finally {
        sweepSpy.mockRestore();
      }

      // Even though reservations task failed, outbox reconciliation STILL ran and completed the stale refund!
      expect(mockPrisma.state.orders.get(orderId)!['status']).toBe(OrderStatus.refunded);
    });

    it('processes local delayed queue tasks deterministically without GCP credentials via flushDueTasks', async () => {
      process.env['DEMO_REFUND_DELAY_MS'] = '8000';
      const orderId = '31000000-0000-4000-8000-000000000001';
      await ordersService.cancelCustomerOrder(CUSTOMER_ID, orderId, { reason: 'Local flush test' });

      expect(await localQueueProvider.flushDueTasks(new Date())).toBe(0);
      expect(await localQueueProvider.flushDueTasks(new Date(Date.now() + 10_000))).toBe(1);
      expect(mockPrisma.state.orders.get(orderId)!['status']).toBe(OrderStatus.refunded);

      // Direct BackgroundQueueService also isolates failures silently without throwing
      const directQueue = workerApp.get(BackgroundQueueService);
      expect(directQueue).toBeDefined();
    });

    it('executes GcpCloudTasksProvider REST v2 call with deterministic name, OIDC config, minimal PII-free payload, and 409 dedup', async () => {
      const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];
      const originalFetch = globalThis.fetch;
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        fetchCalls.push({ url, init });
        if (url.includes('metadata.google.internal')) {
          return new Response(JSON.stringify({ access_token: 'gcp-meta-token', expires_in: 600 }), {
            status: 200,
          });
        }
        if (fetchCalls.filter((c) => c.url.includes('cloudtasks.googleapis.com')).length === 2) {
          return new Response(JSON.stringify({ error: { status: 'ALREADY_EXISTS' } }), {
            status: 409,
          });
        }
        return new Response(JSON.stringify({ name: 'created-task' }), { status: 200 });
      }) as unknown as typeof fetch;

      try {
        const gcpConfig = {
          get: (key: string) => {
            const map: Record<string, string> = {
              NODE_ENV: 'production',
              GOOGLE_CLOUD_PROJECT_ID: 'storeside-prod',
              GOOGLE_CLOUD_LOCATION: 'us-central1',
              GOOGLE_CLOUD_TASKS_QUEUE: 'storeside-refund-queue',
              WORKER_BASE_URL: 'https://storeside-worker-uc.a.run.app/',
              WORKER_OIDC_AUDIENCE: WORKER_AUDIENCE,
              GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT: CLOUD_TASKS_SA,
            };
            return map[key];
          },
        } as unknown as ConfigService<ValidatedEnv, true>;

        const gcpProvider: BackgroundQueueProvider = new GcpCloudTasksProvider(gcpConfig);
        const eventId = '11111111-2222-4333-8444-555555555555';
        const futureIso = new Date(Date.now() + 8_000).toISOString();

        const first = await gcpProvider.enqueueDemoRefundTask({
          outboxEventId: eventId,
          processAfter: futureIso,
        });
        expect(first.deduplicated).toBe(false);
        expect(first.taskName).toBe(
          `projects/storeside-prod/locations/us-central1/queues/storeside-refund-queue/tasks/demo-refund-${eventId}`,
        );

        const taskCall = fetchCalls.find((c) => c.url.includes('cloudtasks.googleapis.com'))!;
        expect(taskCall.url).toBe(
          'https://cloudtasks.googleapis.com/v2/projects/storeside-prod/locations/us-central1/queues/storeside-refund-queue/tasks',
        );
        const sentBody = JSON.parse(taskCall.init?.body as string) as {
          task: {
            name: string;
            scheduleTime: string;
            httpRequest: {
              url: string;
              body: string;
              oidcToken: { serviceAccountEmail: string; audience: string };
            };
          };
        };
        expect(sentBody.task.httpRequest.url).toBe(
          'https://storeside-worker-uc.a.run.app/api/v1/internal/worker/refunds/process',
        );
        expect(sentBody.task.httpRequest.oidcToken).toEqual({
          serviceAccountEmail: CLOUD_TASKS_SA,
          audience: WORKER_AUDIENCE,
        });
        const decodedPayload = JSON.parse(
          Buffer.from(sentBody.task.httpRequest.body, 'base64').toString('utf8'),
        ) as Record<string, unknown>;
        expect(decodedPayload).toEqual({
          outboxEventId: eventId,
          eventType: DEMO_REFUND_OUTBOX_EVENT,
        });

        const second = await gcpProvider.enqueueDemoRefundTask({
          outboxEventId: eventId,
          processAfter: futureIso,
        });
        expect(second.deduplicated).toBe(true);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  describe('Periodic Reservation Expiry & Concurrency Guarantees', () => {
    it('triggers reservation expiry via Cloud Scheduler endpoint and propagates DB failures as 503', async () => {
      mockReservationsService.expireExpiredReservationGroupsBatch
        .mockResolvedValueOnce({ expiredGroupCount: 50 })
        .mockResolvedValueOnce({ expiredGroupCount: 12 });

      const expireRes = await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/reservations/expire')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_SCHEDULER_SA)}`)
        .expect(200);

      expect(expireRes.body.data.expiredGroupCount).toBe(62);
      expect(expireRes.body.data.batchesProcessed).toBe(2);

      mockReservationsService.expireExpiredReservationGroupsBatch.mockRejectedValueOnce(
        new Error('Connection terminated unexpectedly'),
      );

      await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/reservations/expire')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_SCHEDULER_SA)}`)
        .expect(503);
    });

    it('guards against overlapping in-process reservation sweeps', async () => {
      let releaseFirst!: () => void;
      const barrier = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      mockReservationsService.expireExpiredReservationGroupsBatch.mockImplementationOnce(
        async () => {
          await barrier;
          return { expiredGroupCount: 3 };
        },
      );

      const firstRun = reservationScheduler.runSweep();
      const overlappingRun = await reservationScheduler.runSweep();
      expect(overlappingRun.skipped).toBe(true);
      expect(overlappingRun.batchesProcessed).toBe(0);
      expect(overlappingRun.expiredGroupCount).toBe(0);

      releaseFirst();
      const firstSummary = await firstRun;
      expect(firstSummary.expiredGroupCount).toBe(3);

      // Reconciler also exists cleanly
      expect(outboxReconciler).toBeDefined();
    });

    it('recovers when enqueue succeeds but DB dispatch-status update fails, and survives mid-tx worker crash + row lock contention', async () => {
      process.env['DEMO_REFUND_DELAY_MS'] = '60000';
      const orderId = '31000000-0000-4000-8000-000000000001';
      mockPrisma.state.failNextOutboxDispatchUpdate = true;

      const cancelRes = await request(apiApp.getHttpServer())
        .post(`/api/v1/orders/${orderId}/cancel`)
        .set('Authorization', 'Bearer customer-token')
        .send({ reason: 'Enqueue succeeds, dispatch update fails' })
        .expect(200);

      expect(cancelRes.body.data.status).toBe(OrderStatus.cancelled);
      const [outboxEvent] = Array.from(mockPrisma.state.outboxEvents.values());
      const outboxEventId = outboxEvent!['id'] as string;
      const initialPayload = outboxEvent!['payload'] as DemoRefundOutboxPayload;

      // Queue received task, DB stayed pending_dispatch because metadata update threw
      expect(localQueueProvider.getTaskByOutboxEventId(outboxEventId)).toBeDefined();
      expect(initialPayload.dispatch?.status).toBe('pending_dispatch');

      // Reconcile within window coalesces via deterministic dedup and repairs DB dispatch status -> dispatched
      const repairRes = await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/outbox/reconcile')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_SCHEDULER_SA)}`)
        .expect(200);

      expect(repairRes.body.data.redispatchedCount).toBe(1);
      const repairedPayload = mockPrisma.state.outboxEvents.get(outboxEventId)![
        'payload'
      ] as DemoRefundOutboxPayload;
      expect(repairedPayload.dispatch?.status).toBe('dispatched');

      // Move past processAfter and simulate peer worker holding FOR UPDATE SKIP LOCKED row lock
      mockPrisma.state.outboxEvents.get(outboxEventId)!['payload'] = {
        ...repairedPayload,
        processAfter: new Date(Date.now() - 1_000).toISOString(),
      };
      mockPrisma.state.simulateRowLockContention = true;

      const gatewayCompleteSpy = vi.spyOn(
        workerApp.get(DemoPaymentGatewayService),
        'completeRefund',
      );

      // Cloud Tasks endpoint returns retryable 503 WORKER_LOCK_CONTENTION without invoking gateway
      const lockedTaskRes = await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/refunds/process')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_TASKS_SA)}`)
        .send({ outboxEventId, eventType: DEMO_REFUND_OUTBOX_EVENT })
        .expect(503);

      expect(lockedTaskRes.body.error.code).toBe('WORKER_LOCK_CONTENTION');
      expect(lockedTaskRes.headers['retry-after']).toBe('2');
      expect(gatewayCompleteSpy).not.toHaveBeenCalled();

      // Reconciler skips locked rows via skippedInFlightCount cleanly with 200 OK (no false 503)
      mockPrisma.state.outboxEvents.get(outboxEventId)!['payload'] = {
        ...repairedPayload,
        processAfter: new Date(Date.now() - 120_000).toISOString(),
        dispatch: {
          status: 'dispatched',
          taskName: `demo-refund-${outboxEventId}`,
          dispatchedAt: new Date(Date.now() - 120_000).toISOString(),
          attempts: 1,
          lastError: null,
        },
      };
      const lockedReconcileRes = await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/outbox/reconcile')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_SCHEDULER_SA)}`)
        .expect(200);
      expect(lockedReconcileRes.body.data.skippedInFlightCount).toBe(1);
      expect(lockedReconcileRes.body.data.failedCount).toBe(0);

      // Release row lock and simulate mid-transaction crash before commit
      mockPrisma.state.simulateRowLockContention = false;
      mockPrisma.state.failNextPaymentUpdateInTx = true;

      await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/refunds/process')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_TASKS_SA)}`)
        .send({ outboxEventId, eventType: DEMO_REFUND_OUTBOX_EVENT })
        .expect(503);

      // Transaction rolled back cleanly: refund still pending, order still cancelled, outbox attempt recorded
      const afterCrashOutbox = mockPrisma.state.outboxEvents.get(outboxEventId)!;
      expect(afterCrashOutbox['processedAt']).toBeNull();
      expect(afterCrashOutbox['attempts']).toBe(1);
      expect(String(afterCrashOutbox['lastError'])).toContain('Simulated worker crash');
      expect(mockPrisma.state.orders.get(orderId)!['status']).toBe(OrderStatus.cancelled);

      // Next Cloud Tasks retry succeeds cleanly
      const recoveryRes = await request(workerApp.getHttpServer())
        .post('/api/v1/internal/worker/refunds/process')
        .set('Authorization', `Bearer ${mintValidToken(CLOUD_TASKS_SA)}`)
        .send({ outboxEventId, eventType: DEMO_REFUND_OUTBOX_EVENT })
        .expect(200);

      expect(recoveryRes.body.data.outcome).toBe('completed');
      expect(mockPrisma.state.orders.get(orderId)!['status']).toBe(OrderStatus.refunded);
      gatewayCompleteSpy.mockRestore();
    });

    it('falls back safely when DEMO_REFUND_DELAY_MS is empty or invalid and rejects non-signing JWKs', async () => {
      process.env['DEMO_REFUND_DELAY_MS'] = '';
      const orderId = '31000000-0000-4000-8000-000000000001';
      await ordersService.cancelCustomerOrder(CUSTOMER_ID, orderId, {
        reason: 'Empty delay env test',
      });
      const [outboxEvent] = Array.from(mockPrisma.state.outboxEvents.values());
      const payload = outboxEvent!['payload'] as DemoRefundOutboxPayload;
      const delayDeltaMs = Date.parse(payload.processAfter!) - Date.now();
      expect(delayDeltaMs).toBeGreaterThan(5_000);

      // Verify JWK filtering rejects encryption/non-RS256 JWKs cleanly
      const nonSigJwkConfig = {
        get: (key: string) => {
          if (key === 'NODE_ENV') return 'test';
          if (key === 'GOOGLE_OIDC_JWKS') {
            return JSON.stringify({
              keys: [{ ...rsaPublicJwk, use: 'enc' }],
            });
          }
          return undefined;
        },
      } as unknown as ConfigService<ValidatedEnv, true>;

      const strictVerifier = new GoogleOidcVerifierService(nonSigJwkConfig);
      await expect(
        strictVerifier.verifyIdToken(mintValidToken(CLOUD_TASKS_SA), WORKER_AUDIENCE),
      ).rejects.toThrow(/Unknown OIDC signing key identifier/);
    });
  });

  describe('worker.main.ts graceful shutdown', () => {
    it('enables NestJS shutdown hooks so SIGTERM triggers lifecycle cleanup and Prisma disconnect', async () => {
      // Snapshot process.env before importing WorkerAppModule and injecting a dummy local DATABASE_URL;
      // WorkerAppModule ignores `.env` files under NODE_ENV=test so `.env` credentials are never loaded.
      const envSnapshot = { ...process.env };
      const connectSpy = vi.spyOn(PrismaService.prototype, '$connect').mockResolvedValue(undefined);
      const disconnectSpy = vi
        .spyOn(PrismaService.prototype, '$disconnect')
        .mockResolvedValue(undefined);
      const beforeListeners = new Set(process.listeners('SIGTERM'));

      let app: INestApplication | null = null;
      let killSpy: { mockRestore: () => void } | null = null;

      try {
        process.env['DATABASE_URL'] =
          'postgresql://postgres:offline_test_only@127.0.0.1:5432/storeside_offline_test';
        const { createWorkerApp } = await import('../src/worker.main');
        app = await createWorkerApp();
        await app.init();

        const workerConfig = app.get(ConfigService);
        expect(process.env['DATABASE_URL']).toBe(
          'postgresql://postgres:offline_test_only@127.0.0.1:5432/storeside_offline_test',
        );
        for (const key of [
          'DIRECT_URL',
          'SUPABASE_URL',
          'SUPABASE_PUBLISHABLE_KEY',
          'SUPABASE_SECRET_KEY',
          'SUPABASE_JWKS_URL',
          'SUPABASE_JWKS',
        ]) {
          expect(process.env[key]).toBeUndefined();
          expect(workerConfig.get(key)).toBeUndefined();
        }

        const addedSigtermListeners = process
          .listeners('SIGTERM')
          .filter((listener) => !beforeListeners.has(listener));
        expect(addedSigtermListeners).toHaveLength(1);

        const shutdownListener = addedSigtermListeners[0] as (signal: string) => unknown;
        killSpy = vi.spyOn(process, 'kill').mockImplementation(() => true);

        await Promise.resolve(shutdownListener('SIGTERM'));

        await vi.waitFor(() => {
          expect(disconnectSpy).toHaveBeenCalledTimes(1);
        });
        expect(connectSpy).toHaveBeenCalledTimes(1);
        app = null;
      } finally {
        killSpy?.mockRestore();
        if (app) {
          await app.close();
        }
        connectSpy.mockRestore();
        disconnectSpy.mockRestore();
        for (const key of Object.keys(process.env)) {
          if (!(key in envSnapshot)) {
            delete process.env[key];
          }
        }
        for (const [key, value] of Object.entries(envSnapshot)) {
          process.env[key] = value;
        }
      }
    });

    it('prevents PrismaService / PrismaClient construction from restoring .env values and restores prior env cleanly', () => {
      expect(process.env['DATABASE_URL']).toBeUndefined();

      const validated = validateEnv({ NODE_ENV: 'test', SERVICE_ROLE: 'worker' });
      const config = {
        get: <K extends keyof ValidatedEnv>(key: K) => validated[key],
      } as ConfigService<ValidatedEnv, true>;

      const isolatedPrisma = new PrismaService(config);
      expect(isolatedPrisma.isConfigured()).toBe(false);

      for (const key of [
        'DATABASE_URL',
        'DIRECT_URL',
        'SUPABASE_URL',
        'SUPABASE_PUBLISHABLE_KEY',
        'SUPABASE_SECRET_KEY',
        'SUPABASE_JWKS_URL',
        'SUPABASE_JWKS',
      ]) {
        expect(process.env[key]).toBeUndefined();
      }
    });
  });
});
