import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  MemberStatus,
  OrderStatus,
  PaymentStatus,
  PlatformRole,
  ProductStatus,
  StoreRole,
  StoreStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApp } from '../src/app.setup';
import { ERROR_CODES } from '../src/common/constants/error-codes';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { PlatformAdminGuard } from '../src/common/guards/platform-admin.guard';
import { StoreMemberGuard } from '../src/common/guards/store-member.guard';
import { validateEnv } from '../src/config/env.validation';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { AdminModule } from '../src/modules/admin/admin.module';
import { AdminUsersService } from '../src/modules/admin/admin-users.service';
import { AuditModule } from '../src/modules/audit/audit.module';
import { CatalogModule } from '../src/modules/catalog/catalog.module';
import { StoresModule } from '../src/modules/stores/stores.module';
import { SupabaseModule } from '../src/modules/supabase/supabase.module';
import { SupabaseService } from '../src/modules/supabase/supabase.service';

const ADMIN_ID = '10000000-0000-4000-8000-000000000001';
const SELLER_ID = '10000000-0000-4000-8000-000000000002';
const CUSTOMER_ID = '10000000-0000-4000-8000-000000000003';
const SUSPENDED_ADMIN_ID = '10000000-0000-4000-8000-000000000004';
const STORE_A_ID = '20000000-0000-4000-8000-000000000001';
const STORE_B_ID = '20000000-0000-4000-8000-000000000002';
const PLAN_STARTER_ID = '30000000-0000-4000-8000-000000000001';
const PLAN_GROWTH_ID = '30000000-0000-4000-8000-000000000002';
const SUB_A_ID = '40000000-0000-4000-8000-000000000001';

function createInMemoryAdminPrisma() {
  const state = {
    users: new Map<string, Record<string, unknown>>(),
    stores: new Map<string, Record<string, unknown>>(),
    storeMembers: new Map<string, Record<string, unknown>>(),
    products: new Map<string, Record<string, unknown>>(),
    orders: new Map<string, Record<string, unknown>>(),
    payments: new Map<string, Record<string, unknown>>(),
    refunds: new Map<string, Record<string, unknown>>(),
    plans: new Map<string, Record<string, unknown>>(),
    entitlements: new Map<string, Record<string, unknown>>(),
    subscriptions: new Map<string, Record<string, unknown>>(),
    auditLogs: [] as Array<Record<string, unknown>>,
  };

  function seedBase() {
    state.users.clear();
    state.stores.clear();
    state.storeMembers.clear();
    state.products.clear();
    state.orders.clear();
    state.payments.clear();
    state.refunds.clear();
    state.plans.clear();
    state.entitlements.clear();
    state.subscriptions.clear();
    state.auditLogs.length = 0;

    const now = new Date('2026-12-01T10:00:00.000Z');
    state.users.set(ADMIN_ID, {
      id: ADMIN_ID,
      email: 'admin@storeside.test',
      fullName: 'Root Operator',
      avatarUrl: null,
      platformRole: PlatformRole.super_admin,
      isActive: true,
      passwordHash: 'NEVER_EXPOSE_HASH',
      createdAt: now,
      updatedAt: now,
    });
    state.users.set(SELLER_ID, {
      id: SELLER_ID,
      email: 'seller@storeside.test',
      fullName: 'Merchant Owner',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
      passwordHash: 'NEVER_EXPOSE_HASH_2',
      createdAt: now,
      updatedAt: now,
    });
    state.users.set(CUSTOMER_ID, {
      id: CUSTOMER_ID,
      email: 'customer@storeside.test',
      fullName: 'Buyer One',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    state.users.set(SUSPENDED_ADMIN_ID, {
      id: SUSPENDED_ADMIN_ID,
      email: 'suspended-admin@storeside.test',
      fullName: 'Locked Admin',
      avatarUrl: null,
      platformRole: PlatformRole.super_admin,
      isActive: false,
      createdAt: now,
      updatedAt: now,
    });

    state.plans.set(PLAN_STARTER_ID, {
      id: PLAN_STARTER_ID,
      code: 'starter',
      name: 'Starter',
      description: 'Base tier',
      priceMonthly: 0,
      priceYearly: 0,
      currency: 'INR',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    state.plans.set(PLAN_GROWTH_ID, {
      id: PLAN_GROWTH_ID,
      code: 'growth',
      name: 'Growth',
      description: 'Pro tier',
      priceMonthly: 999,
      priceYearly: 9990,
      currency: 'INR',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    state.entitlements.set('ent-1', {
      id: '50000000-0000-4000-8000-000000000001',
      planId: PLAN_STARTER_ID,
      key: 'max_products',
      limitValue: 25,
      featureEnabled: true,
      createdAt: now,
      updatedAt: now,
    });
    state.entitlements.set('ent-2', {
      id: '50000000-0000-4000-8000-000000000002',
      planId: PLAN_GROWTH_ID,
      key: 'max_products',
      limitValue: 500,
      featureEnabled: true,
      createdAt: now,
      updatedAt: now,
    });

    state.stores.set(STORE_A_ID, {
      id: STORE_A_ID,
      ownerId: SELLER_ID,
      name: 'Cedar Goods',
      slug: 'cedar-goods',
      description: 'Craft store',
      logoUrl: null,
      status: StoreStatus.active,
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      settings: {},
      createdAt: now,
      updatedAt: now,
    });
    state.stores.set(STORE_B_ID, {
      id: STORE_B_ID,
      ownerId: SELLER_ID,
      name: 'Clay Archive',
      slug: 'clay-archive',
      description: 'Ceramics studio',
      logoUrl: null,
      status: StoreStatus.active,
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      settings: {},
      createdAt: now,
      updatedAt: now,
    });

    state.storeMembers.set('mem-a', {
      id: '60000000-0000-4000-8000-000000000001',
      storeId: STORE_A_ID,
      userId: SELLER_ID,
      role: StoreRole.owner,
      permissions: ['*'],
      status: MemberStatus.active,
      invitedAt: now,
      joinedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    state.subscriptions.set(SUB_A_ID, {
      id: SUB_A_ID,
      storeId: STORE_A_ID,
      planId: PLAN_STARTER_ID,
      status: SubscriptionStatus.active,
      currentPeriodStart: now,
      currentPeriodEnd: new Date('2027-01-01T00:00:00.000Z'),
      cancelAtPeriodEnd: false,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
    });

    state.products.set('prod-1', {
      id: '70000000-0000-4000-8000-000000000001',
      storeId: STORE_A_ID,
      title: 'Cedar Mug',
      slug: 'cedar-mug',
      status: ProductStatus.active,
      createdAt: now,
      updatedAt: now,
    });

    const orderId = '80000000-0000-4000-8000-000000000001';
    state.orders.set(orderId, {
      id: orderId,
      storeId: STORE_A_ID,
      orderNumber: 'ORD-1001',
      userId: CUSTOMER_ID,
      status: OrderStatus.confirmed,
      paymentStatus: PaymentStatus.paid,
      grandTotal: 1499,
      currency: 'INR',
      placedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    const paymentId = '90000000-0000-4000-8000-000000000001';
    state.payments.set(paymentId, {
      id: paymentId,
      storeId: STORE_A_ID,
      orderId,
      provider: 'demo',
      amount: 1499,
      currency: 'INR',
      status: PaymentStatus.paid,
      createdAt: now,
      updatedAt: now,
    });

    state.auditLogs.push({
      id: '91000000-0000-4000-8000-000000000001',
      storeId: STORE_A_ID,
      actorId: SELLER_ID,
      action: 'store.created',
      resourceType: 'store',
      resourceId: STORE_A_ID,
      beforeData: null,
      afterData: { name: 'Cedar Goods', apiToken: 'raw-secret-123' },
      ipAddress: '127.0.0.1',
      userAgent: 'vitest',
      createdAt: now,
    });
  }

  function matchCondition(actual: unknown, expected: unknown): boolean {
    if (expected === undefined) return true;
    if (expected === null) return actual === null;
    if (typeof expected === 'object' && !Array.isArray(expected) && !(expected instanceof Date)) {
      const obj = expected as Record<string, unknown>;
      if ('not' in obj) {
        if (actual === obj['not']) return false;
      }
      if ('in' in obj && Array.isArray(obj['in'])) {
        if (!obj['in'].includes(actual)) return false;
      }
      if ('notIn' in obj && Array.isArray(obj['notIn'])) {
        if (obj['notIn'].includes(actual)) return false;
      }
      if ('contains' in obj && typeof obj['contains'] === 'string') {
        const hay = String(actual ?? '').toLowerCase();
        const needle = obj['contains'].toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      if ('equals' in obj) {
        const eq = obj['equals'];
        if (obj['mode'] === 'insensitive') {
          if (String(actual ?? '').toLowerCase() !== String(eq ?? '').toLowerCase()) return false;
        } else if (actual !== eq) {
          return false;
        }
      }
      if ('gte' in obj && obj['gte'] instanceof Date && actual instanceof Date) {
        if (actual.getTime() < obj['gte'].getTime()) return false;
      }
      if ('lte' in obj && obj['lte'] instanceof Date && actual instanceof Date) {
        if (actual.getTime() > obj['lte'].getTime()) return false;
      }
      return true;
    }
    return actual === expected;
  }

  function matchRecord(
    row: Record<string, unknown>,
    where: Record<string, unknown> | undefined,
    relationResolver?: (
      key: string,
      row: Record<string, unknown>,
    ) => Record<string, unknown> | null,
  ): boolean {
    if (!where) return true;
    for (const [key, val] of Object.entries(where)) {
      if (val === undefined) continue;
      if (key === 'OR' && Array.isArray(val)) {
        if (
          !val.some((sub) => matchRecord(row, sub as Record<string, unknown>, relationResolver))
        ) {
          return false;
        }
        continue;
      }
      if (relationResolver) {
        const rel = relationResolver(key, row);
        if (rel !== undefined) {
          if (!rel && val !== null) return false;
          if (rel && !matchRecord(rel, val as Record<string, unknown>)) return false;
          continue;
        }
      }
      if (!matchCondition(row[key], val)) return false;
    }
    return true;
  }

  function projectFields<T extends Record<string, unknown>>(
    row: T,
    select: Record<string, unknown> | undefined,
  ): Record<string, unknown> {
    if (!select) return { ...row };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(select)) {
      if (v === true && k in row) {
        out[k] = row[k];
      }
    }
    return out;
  }

  function hydrateStore(store: Record<string, unknown>) {
    const owner = state.users.get(store['ownerId'] as string)!;
    const members = Array.from(state.storeMembers.values())
      .filter((m) => m['storeId'] === store['id'])
      .map((m) => ({
        ...m,
        user: state.users.get(m['userId'] as string)!,
      }));
    const subscriptions = Array.from(state.subscriptions.values())
      .filter((s) => s['storeId'] === store['id'])
      .sort((a, b) => (b['createdAt'] as Date).getTime() - (a['createdAt'] as Date).getTime())
      .map((s) => {
        const plan = state.plans.get(s['planId'] as string)!;
        const entitlements = Array.from(state.entitlements.values()).filter(
          (e) => e['planId'] === plan['id'],
        );
        return { ...s, plan: { ...plan, entitlements } };
      });
    const orders = Array.from(state.orders.values()).filter((o) => o['storeId'] === store['id']);
    const products = Array.from(state.products.values()).filter(
      (p) => p['storeId'] === store['id'],
    );
    return {
      ...store,
      owner,
      members,
      subscriptions,
      orders,
      _count: {
        members: members.length,
        products: products.length,
        orders: orders.length,
      },
    };
  }

  function hydrateUser(user: Record<string, unknown>, args?: { select?: Record<string, unknown> }) {
    const memberships = Array.from(state.storeMembers.values())
      .filter((m) => m['userId'] === user['id'])
      .map((m) => ({
        ...m,
        store: state.stores.get(m['storeId'] as string)!,
      }));
    const ownedStoresCount = Array.from(state.stores.values()).filter(
      (s) => s['ownerId'] === user['id'],
    ).length;
    const ordersCount = Array.from(state.orders.values()).filter(
      (o) => o['userId'] === user['id'],
    ).length;

    const base = projectFields(user, args?.select);
    if (!args?.select || args.select['_count']) {
      base['_count'] = {
        storeMemberships: memberships.length,
        ownedStores: ownedStoresCount,
        orders: ordersCount,
      };
    }
    if (args?.select?.['storeMemberships']) {
      base['storeMemberships'] = memberships;
    }
    return base;
  }

  function hydrateSubscription(sub: Record<string, unknown>) {
    const store = state.stores.get(sub['storeId'] as string)!;
    const plan = state.plans.get(sub['planId'] as string)!;
    const entitlements = Array.from(state.entitlements.values()).filter(
      (e) => e['planId'] === plan['id'],
    );
    return {
      ...sub,
      store,
      plan: {
        ...plan,
        entitlements,
      },
    };
  }

  function hydratePlan(plan: Record<string, unknown>) {
    const entitlements = Array.from(state.entitlements.values()).filter(
      (e) => e['planId'] === plan['id'],
    );
    const totalSubs = Array.from(state.subscriptions.values()).filter(
      (s) => s['planId'] === plan['id'],
    ).length;
    return {
      ...plan,
      entitlements,
      _count: { subscriptions: totalSubs },
    };
  }

  function hydrateAudit(log: Record<string, unknown>) {
    return {
      ...log,
      store: log['storeId'] ? (state.stores.get(log['storeId'] as string) ?? null) : null,
      actor: log['actorId'] ? (state.users.get(log['actorId'] as string) ?? null) : null,
    };
  }

  const models = {
    user: {
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(state.users.values()).filter((u) => matchRecord(u, where)).length,
      findUnique: async ({
        where,
        select,
      }: {
        where: { id?: string; email?: string };
        select?: Record<string, unknown>;
      }) => {
        const found = where.id
          ? state.users.get(where.id)
          : Array.from(state.users.values()).find((u) => u['email'] === where.email);
        return found ? hydrateUser(found, { select }) : null;
      },
      findMany: async ({
        where,
        skip = 0,
        take = 100,
        select,
      }: {
        where?: Record<string, unknown>;
        skip?: number;
        take?: number;
        select?: Record<string, unknown>;
      } = {}) =>
        Array.from(state.users.values())
          .filter((u) => matchRecord(u, where))
          .slice(skip, skip + take)
          .map((u) => hydrateUser(u, { select })),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = state.users.get(where.id)!;
        const next = { ...cur, ...data, updatedAt: new Date() };
        state.users.set(where.id, next);
        return next;
      },
    },

    store: {
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(state.stores.values()).filter((s) =>
          matchRecord(s, where, (k, r) =>
            k === 'owner'
              ? (state.users.get(r['ownerId'] as string) ?? null)
              : (undefined as unknown as null),
          ),
        ).length,
      findUnique: async ({ where }: { where: { id: string } }) => {
        const found = state.stores.get(where.id);
        return found ? hydrateStore(found) : null;
      },
      findFirst: async ({ where }: { where?: Record<string, unknown> } = {}) => {
        const found = Array.from(state.stores.values()).find((s) =>
          matchRecord(s, where, (k, r) =>
            k === 'owner'
              ? (state.users.get(r['ownerId'] as string) ?? null)
              : (undefined as unknown as null),
          ),
        );
        return found ? hydrateStore(found) : null;
      },
      findMany: async ({
        where,
        skip = 0,
        take = 100,
      }: {
        where?: Record<string, unknown>;
        skip?: number;
        take?: number;
      } = {}) =>
        Array.from(state.stores.values())
          .filter((s) =>
            matchRecord(s, where, (k, r) => {
              if (k === 'owner') return state.users.get(r['ownerId'] as string) ?? null;
              return undefined as unknown as null;
            }),
          )
          .slice(skip, skip + take)
          .map((s) => hydrateStore(s)),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = state.stores.get(where.id)!;
        const next = { ...cur, ...data, updatedAt: new Date() };
        state.stores.set(where.id, next);
        return hydrateStore(next);
      },
    },

    storeMember: {
      findUnique: async ({
        where,
      }: {
        where: { storeId_userId: { storeId: string; userId: string } };
      }) => {
        const m = Array.from(state.storeMembers.values()).find(
          (r) =>
            r['storeId'] === where.storeId_userId.storeId &&
            r['userId'] === where.storeId_userId.userId,
        );
        if (!m) return null;
        return {
          ...m,
          store: state.stores.get(m['storeId'] as string)!,
          user: state.users.get(m['userId'] as string)!,
        };
      },
    },

    product: {
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(state.products.values()).filter((p) => matchRecord(p, where)).length,
    },

    order: {
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(state.orders.values()).filter((o) => matchRecord(o, where)).length,
      findMany: async () =>
        Array.from(state.orders.values()).map((o) => ({
          ...o,
          store: state.stores.get(o['storeId'] as string)!,
          payments: Array.from(state.payments.values()).filter((p) => p['orderId'] === o['id']),
        })),
    },

    payment: {
      findMany: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(state.payments.values()).filter((p) => matchRecord(p, where)),
    },

    refund: {
      findMany: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(state.refunds.values())
          .filter((r) => matchRecord(r, where))
          .map((r) => ({
            ...r,
            payment: state.payments.get(r['paymentId'] as string)!,
          })),
    },

    plan: {
      count: async () => state.plans.size,
      findMany: async () => Array.from(state.plans.values()).map((p) => hydratePlan(p)),
      findUnique: async ({ where }: { where: { id?: string; code?: string } }) => {
        const found = where.id
          ? state.plans.get(where.id)
          : Array.from(state.plans.values()).find((p) => p['code'] === where.code);
        return found ? hydratePlan(found) : null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = randomUUID();
        const row = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.plans.set(id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = state.plans.get(where.id)!;
        const next = { ...cur, ...data, updatedAt: new Date() };
        state.plans.set(where.id, next);
        return next;
      },
    },

    entitlement: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = randomUUID();
        const row = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.entitlements.set(id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = state.entitlements.get(where.id)!;
        const next = { ...cur, ...data, updatedAt: new Date() };
        state.entitlements.set(where.id, next);
        return next;
      },
      deleteMany: async ({ where }: { where: { planId: string; key?: { notIn?: string[] } } }) => {
        for (const [k, ent] of state.entitlements.entries()) {
          if (ent['planId'] !== where.planId) continue;
          if (!where.key?.notIn || !where.key.notIn.includes(ent['key'] as string)) {
            state.entitlements.delete(k);
          }
        }
        return { count: 0 };
      },
    },

    subscription: {
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(state.subscriptions.values()).filter((s) => matchRecord(s, where)).length,
      findUnique: async ({ where }: { where: { id: string } }) => {
        const found = state.subscriptions.get(where.id);
        return found ? hydrateSubscription(found) : null;
      },
      findFirst: async ({ where }: { where?: Record<string, unknown> } = {}) => {
        const found = Array.from(state.subscriptions.values()).find((s) => matchRecord(s, where));
        return found ? hydrateSubscription(found) : null;
      },
      findMany: async ({
        where,
        skip = 0,
        take = 100,
      }: {
        where?: Record<string, unknown>;
        skip?: number;
        take?: number;
      } = {}) =>
        Array.from(state.subscriptions.values())
          .filter((s) =>
            matchRecord(s, where, (k, r) => {
              if (k === 'store') return state.stores.get(r['storeId'] as string) ?? null;
              if (k === 'plan') return state.plans.get(r['planId'] as string) ?? null;
              return undefined as unknown as null;
            }),
          )
          .slice(skip, skip + take)
          .map((s) => hydrateSubscription(s)),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = randomUUID();
        const row = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.subscriptions.set(id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = state.subscriptions.get(where.id)!;
        const next = { ...cur, ...data, updatedAt: new Date() };
        state.subscriptions.set(where.id, next);
        return next;
      },
    },

    auditLog: {
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        state.auditLogs.filter((l) =>
          matchRecord(l, where, (k, r) => {
            if (k === 'actor')
              return r['actorId'] ? (state.users.get(r['actorId'] as string) ?? null) : null;
            if (k === 'store')
              return r['storeId'] ? (state.stores.get(r['storeId'] as string) ?? null) : null;
            return undefined as unknown as null;
          }),
        ).length,
      findMany: async ({
        where,
        skip = 0,
        take = 50,
      }: {
        where?: Record<string, unknown>;
        skip?: number;
        take?: number;
      } = {}) =>
        [...state.auditLogs]
          .reverse()
          .filter((l) =>
            matchRecord(l, where, (k, r) => {
              if (k === 'actor')
                return r['actorId'] ? (state.users.get(r['actorId'] as string) ?? null) : null;
              if (k === 'store')
                return r['storeId'] ? (state.stores.get(r['storeId'] as string) ?? null) : null;
              return undefined as unknown as null;
            }),
          )
          .slice(skip, skip + take)
          .map((l) => hydrateAudit(l)),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), ...data, createdAt: new Date() };
        state.auditLogs.push(row);
        return row;
      },
    },
  };

  const db = {
    ...models,
    $queryRaw: async () => [{ ok: 1 }],
    $transaction: async <T>(cb: (client: typeof models) => Promise<T>): Promise<T> => cb(models),
    reset: () => seedBase(),
    clearAllData: () => {
      state.users.clear();
      state.stores.clear();
      state.storeMembers.clear();
      state.products.clear();
      state.orders.clear();
      state.payments.clear();
      state.refunds.clear();
      state.plans.clear();
      state.entitlements.clear();
      state.subscriptions.clear();
      state.auditLogs.length = 0;
      const now = new Date();
      state.users.set(ADMIN_ID, {
        id: ADMIN_ID,
        email: 'admin@storeside.test',
        fullName: 'Root Operator',
        avatarUrl: null,
        platformRole: PlatformRole.super_admin,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
    },
    _state: state,
  };

  seedBase();
  return db;
}

describe('Phase 5: Platform Admin & Security Isolation (e2e)', () => {
  let app: INestApplication;
  let adminUsersService: AdminUsersService;
  const mockPrisma = createInMemoryAdminPrisma();

  const tokenUsers: Record<string, { userId: string; email: string }> = {
    'admin-token': { userId: ADMIN_ID, email: 'admin@storeside.test' },
    'seller-token': { userId: SELLER_ID, email: 'seller@storeside.test' },
    'customer-token': { userId: CUSTOMER_ID, email: 'customer@storeside.test' },
    'suspended-admin-token': {
      userId: SUSPENDED_ADMIN_ID,
      email: 'suspended-admin@storeside.test',
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validate: validateEnv,
        }),
        PrismaModule,
        AuditModule,
        SupabaseModule,
        StoresModule,
        CatalogModule,
        AdminModule,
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
      .overrideProvider(SupabaseService)
      .useValue({
        getPublicProductMediaUrl: (path: string) => `https://cdn.example.supabase.co/${path}`,
        verifyUserToken: vi.fn(async (token: string) => {
          const entry = tokenUsers[token];
          if (!entry) throw new Error('Invalid token');
          return { userId: entry.userId, email: entry.email, rawClaims: {} };
        }),
      })
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    adminUsersService = moduleRef.get(AdminUsersService);
  });

  beforeEach(() => {
    mockPrisma.reset();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('rejects unauthenticated requests across all /admin endpoints (401)', async () => {
    await request(app.getHttpServer()).get('/api/v1/admin/dashboard').expect(401);
    await request(app.getHttpServer()).get('/api/v1/admin/stores').expect(401);
    await request(app.getHttpServer()).get('/api/v1/admin/users').expect(401);
    await request(app.getHttpServer()).get('/api/v1/admin/plans').expect(401);
    await request(app.getHttpServer()).get('/api/v1/admin/subscriptions').expect(401);
    await request(app.getHttpServer()).get('/api/v1/admin/audit-logs').expect(401);
  });

  it('denies customer users and store owners across all /admin endpoints (403)', async () => {
    for (const token of ['customer-token', 'seller-token']) {
      await request(app.getHttpServer())
        .get('/api/v1/admin/dashboard')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
      await request(app.getHttpServer())
        .post(`/api/v1/admin/stores/${STORE_A_ID}/suspend`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'Unauthorized attempt' })
        .expect(403);
      await request(app.getHttpServer())
        .patch(`/api/v1/admin/users/${CUSTOMER_ID}/role`)
        .set('Authorization', `Bearer ${token}`)
        .send({ platformRole: PlatformRole.super_admin })
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/v1/admin/plans')
        .set('Authorization', `Bearer ${token}`)
        .send({ code: 'hack', name: 'Hack', priceMonthly: 0 })
        .expect(403);
      await request(app.getHttpServer())
        .patch(`/api/v1/admin/subscriptions/${SUB_A_ID}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: SubscriptionStatus.cancelled })
        .expect(403);
      await request(app.getHttpServer())
        .get('/api/v1/admin/audit-logs')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    }

    // Suspended super_admin is rejected by JwtAuthGuard before entering PlatformAdminGuard
    const suspendedRes = await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard')
      .set('Authorization', 'Bearer suspended-admin-token')
      .expect(403);
    expect(suspendedRes.body.error.code).toBe(ERROR_CODES.ACCOUNT_INACTIVE);
  });

  it('returns accurate dashboard counts and strictly separates demo payment totals from real revenue', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard')
      .set('Authorization', 'Bearer admin-token')
      .expect(200);

    const data = res.body.data;
    expect(data.metrics.totalUsers).toBe(4);
    expect(data.metrics.activeUsers).toBe(3);
    expect(data.metrics.suspendedUsers).toBe(1);
    expect(data.metrics.totalStores).toBe(2);
    expect(data.metrics.totalOrders).toBe(1);
    expect(data.revenueSummary.collectedRealRevenue).toBe(0);
    expect(data.revenueSummary.simulatedDemoPaidTotal).toBe(1499);
    expect(data.revenueSummary.simulatedDemoOrderCount).toBe(1);
    expect(data.revenueSummary.disclaimer).toContain('Simulated demo gateway volume');

    // Also verifies zero-record resilience
    mockPrisma.clearAllData();
    const zeroRes = await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard')
      .set('Authorization', 'Bearer admin-token')
      .expect(200);

    expect(zeroRes.body.data.metrics.totalStores).toBe(0);
    expect(zeroRes.body.data.metrics.totalOrders).toBe(0);
    expect(zeroRes.body.data.revenueSummary.collectedRealRevenue).toBe(0);
    expect(zeroRes.body.data.recentStores).toEqual([]);
  });

  it('suspends and reactivates stores, blocks suspended store writes, and writes audit logs', async () => {
    const listRes = await request(app.getHttpServer())
      .get('/api/v1/admin/stores?search=cedar')
      .set('Authorization', 'Bearer admin-token')
      .expect(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].slug).toBe('cedar-goods');

    const suspendRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/stores/${STORE_A_ID}/suspend`)
      .set('Authorization', 'Bearer admin-token')
      .send({ reason: 'Compliance verification' })
      .expect(200);
    expect(suspendRes.body.data.status).toBe(StoreStatus.suspended);

    // Merchant mutations fail with STORE_SUSPENDED while read-only inspection remains intact
    const merchantPatch = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_A_ID}`)
      .set('Authorization', 'Bearer seller-token')
      .send({ name: 'Should Be Blocked' })
      .expect(403);
    expect(merchantPatch.body.error.code).toBe(ERROR_CODES.STORE_SUSPENDED);

    // Public storefront discovery excludes suspended stores while leaving other active stores visible
    const storefrontRes = await request(app.getHttpServer())
      .get('/api/v1/storefront/stores')
      .expect(200);
    expect(storefrontRes.body.data.map((s: { slug: string }) => s.slug)).toEqual(['clay-archive']);

    // Repeat suspend conflicts cleanly
    await request(app.getHttpServer())
      .post(`/api/v1/admin/stores/${STORE_A_ID}/suspend`)
      .set('Authorization', 'Bearer admin-token')
      .send({})
      .expect(409);

    const reactivateRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/stores/${STORE_A_ID}/reactivate`)
      .set('Authorization', 'Bearer admin-token')
      .send({ reason: 'Resolved' })
      .expect(200);
    expect(reactivateRes.body.data.status).toBe(StoreStatus.active);

    const actions = mockPrisma._state.auditLogs.map((l) => l['action']);
    expect(actions).toContain('admin.store.suspended');
    expect(actions).toContain('admin.store.reactivated');
  });

  it('enforces self-protection, last-admin protection, user suspension, and zero secret exposure', async () => {
    const usersRes = await request(app.getHttpServer())
      .get('/api/v1/admin/users?platformRole=user')
      .set('Authorization', 'Bearer admin-token')
      .expect(200);
    expect(JSON.stringify(usersRes.body)).not.toContain('NEVER_EXPOSE_HASH');

    const selfSuspend = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${ADMIN_ID}/suspend`)
      .set('Authorization', 'Bearer admin-token')
      .send({})
      .expect(409);
    expect(selfSuspend.body.error.code).toBe(ERROR_CODES.CANNOT_MODIFY_SELF);

    const selfDemote = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${ADMIN_ID}/role`)
      .set('Authorization', 'Bearer admin-token')
      .send({ platformRole: PlatformRole.user })
      .expect(409);
    expect(selfDemote.body.error.code).toBe(ERROR_CODES.CANNOT_MODIFY_SELF);

    // Promote customer -> then demoting customer when ADMIN_ID exists succeeds,
    // while another admin trying to suspend/demote the last remaining admin fails.
    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${CUSTOMER_ID}/suspend`)
      .set('Authorization', 'Bearer admin-token')
      .send({ reason: 'Abuse report' })
      .expect(200);

    // Suspended customer immediately fails JwtAuthGuard
    const lockedRes = await request(app.getHttpServer())
      .get('/api/v1/stores')
      .set('Authorization', 'Bearer customer-token')
      .expect(403);
    expect(lockedRes.body.error.code).toBe(ERROR_CODES.ACCOUNT_INACTIVE);

    // Inactive user cannot be promoted
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${CUSTOMER_ID}/role`)
      .set('Authorization', 'Bearer admin-token')
      .send({ platformRole: PlatformRole.super_admin })
      .expect(409);

    // Reactivate customer then promote
    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${CUSTOMER_ID}/reactivate`)
      .set('Authorization', 'Bearer admin-token')
      .send({ reason: 'Cleared' })
      .expect(200);

    const promoted = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${CUSTOMER_ID}/role`)
      .set('Authorization', 'Bearer admin-token')
      .send({ platformRole: PlatformRole.super_admin })
      .expect(200);
    expect(promoted.body.data.platformRole).toBe(PlatformRole.super_admin);

    // Demote CUSTOMER_ID back so ADMIN_ID is again the sole active super_admin, then verify last-admin protection
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${CUSTOMER_ID}/role`)
      .set('Authorization', 'Bearer admin-token')
      .send({ platformRole: PlatformRole.user })
      .expect(200);

    await expect(
      adminUsersService.suspendUser(
        SELLER_ID,
        ADMIN_ID,
        { reason: 'Attempt last-admin suspend' },
        { ipAddress: '127.0.0.1', userAgent: 'vitest' },
      ),
    ).rejects.toThrow(/last active platform administrator/i);

    await expect(
      adminUsersService.updateUserRole(
        SELLER_ID,
        ADMIN_ID,
        { platformRole: PlatformRole.user },
        { ipAddress: '127.0.0.1', userAgent: 'vitest' },
      ),
    ).rejects.toThrow(/last active platform administrator/i);
  });

  it('manages plans, entitlements, and store subscriptions cleanly without data loss', async () => {
    // Cannot deactivate default starter plan
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/plans/${PLAN_STARTER_ID}`)
      .set('Authorization', 'Bearer admin-token')
      .send({ isActive: false })
      .expect(409);

    const createdPlan = await request(app.getHttpServer())
      .post('/api/v1/admin/plans')
      .set('Authorization', 'Bearer admin-token')
      .send({
        code: 'enterprise_custom',
        name: 'Enterprise Custom',
        priceMonthly: 4999,
        currency: 'INR',
        entitlements: [{ key: 'max_products', limitValue: 50000, featureEnabled: true }],
      })
      .expect(201);
    expect(createdPlan.body.data.code).toBe('enterprise_custom');

    // Store A already has active SUB_A_ID -> creating second live subscription fails (409)
    await request(app.getHttpServer())
      .post('/api/v1/admin/subscriptions')
      .set('Authorization', 'Bearer admin-token')
      .send({
        storeId: STORE_A_ID,
        planId: PLAN_GROWTH_ID,
        status: SubscriptionStatus.active,
      })
      .expect(409);

    // Store B has no subscription -> assigning succeeds
    await request(app.getHttpServer())
      .post('/api/v1/admin/subscriptions')
      .set('Authorization', 'Bearer admin-token')
      .send({
        storeId: STORE_B_ID,
        planId: PLAN_GROWTH_ID,
        status: SubscriptionStatus.active,
      })
      .expect(201);

    const updatedSub = await request(app.getHttpServer())
      .patch(`/api/v1/admin/subscriptions/${SUB_A_ID}`)
      .set('Authorization', 'Bearer admin-token')
      .send({
        planId: createdPlan.body.data.id,
        status: SubscriptionStatus.active,
        cancelAtPeriodEnd: true,
        reason: 'Custom enterprise upgrade',
      })
      .expect(200);
    expect(updatedSub.body.data.planCode).toBe('enterprise_custom');
    expect(updatedSub.body.data.cancelAtPeriodEnd).toBe(true);
  });

  it('serves redacted read-only audit logs and rejects mutating audit endpoints', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs?action=store.created')
      .set('Authorization', 'Bearer admin-token')
      .expect(200);

    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].afterData.apiToken).toBe('[REDACTED]');

    await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs?from=2026-12-05T00:00:00.000Z&to=2026-12-01T00:00:00.000Z')
      .set('Authorization', 'Bearer admin-token')
      .expect(400);

    await request(app.getHttpServer())
      .delete('/api/v1/admin/audit-logs/91000000-0000-4000-8000-000000000001')
      .set('Authorization', 'Bearer admin-token')
      .expect(404);
  });
});
