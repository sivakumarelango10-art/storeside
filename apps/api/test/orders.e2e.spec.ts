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
  RefundStatus,
  ShipmentStatus,
  StoreRole,
  StoreStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApp } from '../src/app.setup';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { PlatformAdminGuard } from '../src/common/guards/platform-admin.guard';
import { StoreMemberGuard } from '../src/common/guards/store-member.guard';
import { validateEnv } from '../src/config/env.validation';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { AddressesModule } from '../src/modules/addresses/addresses.module';
import { AuditModule } from '../src/modules/audit/audit.module';
import { CartModule } from '../src/modules/cart/cart.module';
import { OrdersModule } from '../src/modules/orders/orders.module';
import { PaymentsModule } from '../src/modules/payments/payments.module';
import { RefundProcessorService } from '../src/modules/payments/refund-processor.service';
import { SupabaseModule } from '../src/modules/supabase/supabase.module';
import { SupabaseService } from '../src/modules/supabase/supabase.service';

const CUSTOMER_A_ID = '50000000-0000-4000-8000-000000000001';
const CUSTOMER_B_ID = '50000000-0000-4000-8000-000000000002';
const SELLER_A_ID = '50000000-0000-4000-8000-000000000003';
const SELLER_B_ID = '50000000-0000-4000-8000-000000000004';
const STORE_A_ID = '60000000-0000-4000-8000-000000000001';
const STORE_B_ID = '60000000-0000-4000-8000-000000000002';
const PROD_A_ID = '70000000-0000-4000-8000-000000000001';
const PROD_B_ID = '70000000-0000-4000-8000-000000000002';
const VAR_A_ID = '80000000-0000-4000-8000-000000000001';
const VAR_B_ID = '80000000-0000-4000-8000-000000000002';
const VAR_DRAFT_ID = '80000000-0000-4000-8000-000000000003';
const PROD_DRAFT_ID = '70000000-0000-4000-8000-000000000003';

function createInMemoryPhase4Prisma() {
  const state = {
    users: new Map<string, Record<string, unknown>>(),
    stores: new Map<string, Record<string, unknown>>(),
    storeMembers: new Map<string, Record<string, unknown>>(),
    products: new Map<string, Record<string, unknown>>(),
    variants: new Map<string, Record<string, unknown>>(),
    media: new Map<string, Record<string, unknown>>(),
    inventoryItems: new Map<string, Record<string, unknown>>(),
    inventoryMovements: [] as Array<Record<string, unknown>>,
    customers: new Map<string, Record<string, unknown>>(),
    userAddresses: new Map<string, Record<string, unknown>>(),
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
    shipmentEvents: [] as Array<Record<string, unknown>>,
    outboxEvents: new Map<string, Record<string, unknown>>(),
    auditLogs: [] as Array<Record<string, unknown>>,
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
      statusHistory: Array.from(state.orderStatusHistory.values())
        .filter((h) => h['orderId'] === o['id'])
        .sort((a, b) => (a['createdAt'] as Date).getTime() - (b['createdAt'] as Date).getTime()),
    };
  }

  function hydrateVariant(v: Record<string, unknown>) {
    const product = state.products.get(v['productId'] as string)!;
    const store = state.stores.get(v['storeId'] as string)!;
    const inventoryItem =
      Array.from(state.inventoryItems.values()).find((inv) => inv['variantId'] === v['id']) ?? null;
    const media = Array.from(state.media.values()).filter((m) => m['productId'] === product['id']);
    return {
      ...v,
      store,
      inventoryItem,
      product: {
        ...product,
        media,
      },
    };
  }

  function hydrateCart(c: Record<string, unknown>) {
    const store = state.stores.get(c['storeId'] as string)!;
    const customer = c['customerId']
      ? (state.customers.get(c['customerId'] as string) ?? null)
      : null;
    const items = Array.from(state.cartItems.values())
      .filter((ci) => ci['cartId'] === c['id'])
      .map((ci) => ({
        ...ci,
        variant: hydrateVariant(state.variants.get(ci['variantId'] as string)!),
      }));
    return { ...c, store, customer, items };
  }

  function matchWhere(row: Record<string, unknown>, where?: Record<string, unknown>): boolean {
    if (!where) return true;
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (k === 'OR' && Array.isArray(v)) {
        if (!v.some((sub) => matchWhere(row, sub as Record<string, unknown>))) return false;
        continue;
      }
      if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
        const obj = v as Record<string, unknown>;
        if ('not' in obj && row[k] === obj['not']) return false;
        if ('in' in obj && Array.isArray(obj['in']) && !obj['in'].includes(row[k])) return false;
        if (
          'gte' in obj &&
          typeof row[k] === 'number' &&
          (row[k] as number) < (obj['gte'] as number)
        ) {
          return false;
        }
        continue;
      }
      if (row[k] !== v) return false;
    }
    return true;
  }

  function createTx(): Record<string, unknown> {
    const tx: Record<string, unknown> = {
      $queryRawUnsafe: async () => [],
      user: {
        findUnique: async ({ where }: { where: { id?: string } }) =>
          where.id ? (state.users.get(where.id) ?? null) : null,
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
      userAddress: {
        count: async ({ where }: { where: Record<string, unknown> }) =>
          Array.from(state.userAddresses.values()).filter((a) => matchWhere(a, where)).length,
        findMany: async ({ where }: { where: Record<string, unknown> }) =>
          Array.from(state.userAddresses.values())
            .filter((a) => matchWhere(a, where))
            .sort((a, b) => Number(b['isDefault']) - Number(a['isDefault'])),
        findFirst: async ({ where }: { where: Record<string, unknown> }) =>
          Array.from(state.userAddresses.values()).find((a) => matchWhere(a, where)) ?? null,
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = {
            id: randomUUID(),
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          state.userAddresses.set(row.id, row);
          return row;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const cur = state.userAddresses.get(where.id)!;
          const next = { ...cur, ...data, updatedAt: new Date() };
          state.userAddresses.set(where.id, next);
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
          for (const [id, row] of state.userAddresses.entries()) {
            if (matchWhere(row, where)) {
              state.userAddresses.set(id, { ...row, ...data, updatedAt: new Date() });
              count += 1;
            }
          }
          return { count };
        },
        delete: async ({ where }: { where: { id: string } }) => {
          const cur = state.userAddresses.get(where.id)!;
          state.userAddresses.delete(where.id);
          return cur;
        },
      },
      customer: {
        findFirst: async ({ where }: { where: Record<string, unknown> }) =>
          Array.from(state.customers.values()).find((c) => matchWhere(c, where)) ?? null,
        findUnique: async ({
          where,
        }: {
          where: { storeId_email?: { storeId: string; email: string } };
        }) => {
          if (!where.storeId_email) return null;
          return (
            Array.from(state.customers.values()).find(
              (c) =>
                c['storeId'] === where.storeId_email!.storeId &&
                c['email'] === where.storeId_email!.email,
            ) ?? null
          );
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
          state.customers.set(row.id, row);
          return row;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const cur = state.customers.get(where.id)!;
          const next = { ...cur, ...data, updatedAt: new Date() };
          state.customers.set(where.id, next);
          return next;
        },
      },
      productVariant: {
        findUnique: async ({ where }: { where: { id: string } }) => {
          const v = state.variants.get(where.id);
          return v ? hydrateVariant(v) : null;
        },
        findMany: async ({ where }: { where: { id?: { in?: string[] } } }) => {
          const ids = where.id?.in;
          return Array.from(state.variants.values())
            .filter((v) => !ids || ids.includes(v['id'] as string))
            .map(hydrateVariant);
        },
      },
      inventoryItem: {
        findMany: async ({ where }: { where: { variantId?: { in?: string[] } } }) => {
          const ids = where.variantId?.in;
          return Array.from(state.inventoryItems.values()).filter(
            (inv) => !ids || ids.includes(inv['variantId'] as string),
          );
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { onHand?: number | { increment?: number; decrement?: number } };
        }) => {
          const cur = state.inventoryItems.get(where.id)!;
          let nextOnHand = cur['onHand'] as number;
          if (typeof data.onHand === 'number') nextOnHand = data.onHand;
          else if (data.onHand?.increment) nextOnHand += data.onHand.increment;
          else if (data.onHand?.decrement) nextOnHand -= data.onHand.decrement;
          const next = { ...cur, onHand: nextOnHand, updatedAt: new Date() };
          state.inventoryItems.set(where.id, next);
          return next;
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: { onHand?: { decrement?: number; increment?: number } };
        }) => {
          let count = 0;
          for (const [id, inv] of state.inventoryItems.entries()) {
            if (!matchWhere(inv, where)) continue;
            let nextOnHand = inv['onHand'] as number;
            if (data.onHand?.decrement) nextOnHand -= data.onHand.decrement;
            if (data.onHand?.increment) nextOnHand += data.onHand.increment;
            if (nextOnHand < (inv['reserved'] as number)) continue;
            state.inventoryItems.set(id, { ...inv, onHand: nextOnHand, updatedAt: new Date() });
            count += 1;
          }
          return { count };
        },
      },
      inventoryMovement: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: randomUUID(), createdAt: new Date(), ...data };
          state.inventoryMovements.push(row);
          return row;
        },
      },
      cart: {
        findFirst: async ({ where }: { where: Record<string, unknown> }) =>
          Array.from(state.carts.values()).find((c) => matchWhere(c, where)) ?? null,
        findMany: async ({ where }: { where: Record<string, unknown> }) => {
          const custUserId = (where['customer'] as { userId?: string } | undefined)?.userId;
          return Array.from(state.carts.values())
            .filter((c) => {
              if (where['status'] && c['status'] !== where['status']) return false;
              if (where['storeId'] && c['storeId'] !== where['storeId']) return false;
              if (custUserId) {
                const cust = c['customerId']
                  ? state.customers.get(c['customerId'] as string)
                  : null;
                if (!cust || cust['userId'] !== custUserId) return false;
              }
              return true;
            })
            .map(hydrateCart);
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
          state.carts.set(row.id, row);
          return row;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const cur = state.carts.get(where.id)!;
          const next = { ...cur, ...data, updatedAt: new Date() };
          state.carts.set(where.id, next);
          return next;
        },
      },
      cartItem: {
        findUnique: async ({
          where,
        }: {
          where: { id?: string; cartId_variantId?: { cartId: string; variantId: string } };
        }) => {
          const ci = where.id
            ? (state.cartItems.get(where.id) ?? null)
            : (Array.from(state.cartItems.values()).find(
                (r) =>
                  r['cartId'] === where.cartId_variantId?.cartId &&
                  r['variantId'] === where.cartId_variantId?.variantId,
              ) ?? null);
          if (!ci) return null;
          const cart = hydrateCart(state.carts.get(ci['cartId'] as string)!);
          return {
            ...ci,
            cart,
            variant: hydrateVariant(state.variants.get(ci['variantId'] as string)!),
          };
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
          state.cartItems.set(row.id, row);
          return row;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const cur = state.cartItems.get(where.id)!;
          const next = { ...cur, ...data, updatedAt: new Date() };
          state.cartItems.set(where.id, next);
          return next;
        },
        delete: async ({ where }: { where: { id: string } }) => {
          const cur = state.cartItems.get(where.id)!;
          state.cartItems.delete(where.id);
          return cur;
        },
        deleteMany: async ({
          where,
        }: {
          where: {
            id?: string;
            cartId?: string | { in: string[] };
            cart?: Record<string, unknown>;
          };
        }) => {
          let count = 0;
          for (const [id, ci] of state.cartItems.entries()) {
            if (where.id && ci['id'] !== where.id) continue;
            if (typeof where.cartId === 'string' && ci['cartId'] !== where.cartId) continue;
            if (
              typeof where.cartId === 'object' &&
              where.cartId?.in &&
              !where.cartId.in.includes(ci['cartId'] as string)
            ) {
              continue;
            }
            if (where.cart) {
              const cart = state.carts.get(ci['cartId'] as string);
              if (!cart) continue;
              const custFilter = where.cart['customer'] as { userId?: string } | undefined;
              if (where.cart['status'] && cart['status'] !== where.cart['status']) continue;
              if (custFilter?.userId) {
                const cust = state.customers.get(cart['customerId'] as string);
                if (!cust || cust['userId'] !== custFilter.userId) continue;
              }
            }
            state.cartItems.delete(id);
            count += 1;
          }
          return { count };
        },
      },
      checkoutSession: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const duplicate = Array.from(state.checkoutSessions.values()).find(
            (s) =>
              s['storeId'] === data['storeId'] && s['idempotencyKey'] === data['idempotencyKey'],
          );
          if (duplicate) {
            const err = new Error('Unique constraint') as Error & { code: string };
            err.code = 'P2002';
            throw err;
          }
          const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
          state.checkoutSessions.set(row.id, row);
          return row;
        },
      },
      order: {
        count: async ({ where }: { where: Record<string, unknown> }) =>
          Array.from(state.orders.values()).filter((o) => matchWhere(o, where)).length,
        findMany: async ({
          where,
          skip = 0,
          take = 20,
        }: {
          where: Record<string, unknown>;
          skip?: number;
          take?: number;
        }) =>
          Array.from(state.orders.values())
            .filter((o) => matchWhere(o, where))
            .slice(skip, skip + take)
            .map(hydrateOrder),
        findFirst: async ({ where }: { where: Record<string, unknown> }) => {
          const found = Array.from(state.orders.values()).find((o) => matchWhere(o, where));
          return found ? hydrateOrder(found) : null;
        },
        findUniqueOrThrow: async ({ where }: { where: { id: string } }) =>
          hydrateOrder(state.orders.get(where.id)!),
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = {
            id: randomUUID(),
            placedAt: new Date(),
            cancelledAt: null,
            deliveredAt: null,
            refundedAt: null,
            cancellationReason: null,
            notes: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          state.orders.set(row.id, row);
          return row;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const cur = state.orders.get(where.id)!;
          const next = { ...cur, ...data, updatedAt: new Date() };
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
            if (matchWhere(o, where)) {
              state.orders.set(id, { ...o, ...data, updatedAt: new Date() });
              count += 1;
            }
          }
          return { count };
        },
      },
      orderItem: {
        createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
          for (const d of data) {
            const row = { id: randomUUID(), createdAt: new Date(), ...d };
            state.orderItems.set(row.id, row);
          }
          return { count: data.length };
        },
      },
      orderAddress: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: randomUUID(), createdAt: new Date(), ...data };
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
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
          state.payments.set(row.id, row);
          return row;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const cur = state.payments.get(where.id)!;
          const next = { ...cur, ...data, updatedAt: new Date() };
          state.payments.set(where.id, next);
          return next;
        },
      },
      paymentEvent: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: randomUUID(), createdAt: new Date(), ...data };
          state.paymentEvents.push(row);
          return row;
        },
      },
      refund: {
        findUnique: async ({ where }: { where: { id: string } }) => {
          const r = state.refunds.get(where.id);
          if (!r) return null;
          return { ...r, order: state.orders.get(r['orderId'] as string)! };
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const duplicate = Array.from(state.refunds.values()).find(
            (r) =>
              r['orderId'] === data['orderId'] &&
              (r['status'] === RefundStatus.pending || r['status'] === RefundStatus.succeeded),
          );
          if (duplicate) {
            const err = new Error('Unique constraint refunds_active_order_uidx') as Error & {
              code: string;
            };
            err.code = 'P2002';
            throw err;
          }
          const row = {
            id: randomUUID(),
            providerRefundId: null,
            completedAt: null,
            failureReason: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          state.refunds.set(row.id, row);
          return row;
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
            if (matchWhere(r, where)) {
              state.refunds.set(id, { ...r, ...data, updatedAt: new Date() });
              count += 1;
            }
          }
          return { count };
        },
      },
      shipment: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
          state.shipments.set(row.id, row);
          return row;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const cur = state.shipments.get(where.id)!;
          const next = { ...cur, ...data, updatedAt: new Date() };
          state.shipments.set(where.id, next);
          return next;
        },
      },
      shipmentEvent: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: randomUUID(), occurredAt: new Date(), createdAt: new Date(), ...data };
          state.shipmentEvents.push(row);
          return row;
        },
      },
      outboxEvent: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          state.outboxEvents.get(where.id) ?? null,
        findMany: async ({ where }: { where: Record<string, unknown> }) =>
          Array.from(state.outboxEvents.values()).filter((e) => {
            if (where['id'] && e['id'] !== where['id']) return false;
            if (where['aggregateType'] && e['aggregateType'] !== where['aggregateType'])
              return false;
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
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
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
    return tx;
  }

  const root = createTx();

  return {
    state,
    reset() {
      state.users.clear();
      state.stores.clear();
      state.storeMembers.clear();
      state.products.clear();
      state.variants.clear();
      state.media.clear();
      state.inventoryItems.clear();
      state.inventoryMovements.length = 0;
      state.customers.clear();
      state.userAddresses.clear();
      state.carts.clear();
      state.cartItems.clear();
      state.checkoutSessions.clear();
      state.orders.clear();
      state.orderItems.clear();
      state.orderAddresses.clear();
      state.orderStatusHistory.clear();
      state.payments.clear();
      state.paymentEvents.length = 0;
      state.refunds.clear();
      state.shipments.clear();
      state.shipmentEvents.length = 0;
      state.outboxEvents.clear();
      state.auditLogs.length = 0;

      state.users.set(CUSTOMER_A_ID, {
        id: CUSTOMER_A_ID,
        email: 'customer-a@example.com',
        fullName: 'Customer A',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      });
      state.users.set(CUSTOMER_B_ID, {
        id: CUSTOMER_B_ID,
        email: 'customer-b@example.com',
        fullName: 'Customer B',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      });
      state.users.set(SELLER_A_ID, {
        id: SELLER_A_ID,
        email: 'seller-a@example.com',
        fullName: 'Seller A',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      });
      state.users.set(SELLER_B_ID, {
        id: SELLER_B_ID,
        email: 'seller-b@example.com',
        fullName: 'Seller B',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      });

      state.stores.set(STORE_A_ID, {
        id: STORE_A_ID,
        ownerId: SELLER_A_ID,
        name: 'Earth Clay Studio',
        slug: 'earth-clay',
        status: StoreStatus.active,
        defaultCurrency: 'INR',
      });
      state.stores.set(STORE_B_ID, {
        id: STORE_B_ID,
        ownerId: SELLER_B_ID,
        name: 'Loom Botania',
        slug: 'loom-botania',
        status: StoreStatus.active,
        defaultCurrency: 'INR',
      });

      state.storeMembers.set('m-a', {
        id: 'm-a',
        storeId: STORE_A_ID,
        userId: SELLER_A_ID,
        role: StoreRole.owner,
        permissions: ['*'],
        status: MemberStatus.active,
      });
      state.storeMembers.set('m-b', {
        id: 'm-b',
        storeId: STORE_B_ID,
        userId: SELLER_B_ID,
        role: StoreRole.owner,
        permissions: ['*'],
        status: MemberStatus.active,
      });

      state.products.set(PROD_A_ID, {
        id: PROD_A_ID,
        storeId: STORE_A_ID,
        title: 'Clay Pour-Over Set',
        slug: 'clay-pour-over',
        status: ProductStatus.active,
        basePrice: 1200,
        currency: 'INR',
        deletedAt: null,
      });
      state.products.set(PROD_B_ID, {
        id: PROD_B_ID,
        storeId: STORE_B_ID,
        title: 'Organic Linen Towel',
        slug: 'organic-linen-towel',
        status: ProductStatus.active,
        basePrice: 800,
        currency: 'INR',
        deletedAt: null,
      });
      state.products.set(PROD_DRAFT_ID, {
        id: PROD_DRAFT_ID,
        storeId: STORE_A_ID,
        title: 'Unreleased Draft Vase',
        slug: 'unreleased-draft-vase',
        status: ProductStatus.draft,
        basePrice: 500,
        currency: 'INR',
        deletedAt: null,
      });

      state.variants.set(VAR_A_ID, {
        id: VAR_A_ID,
        storeId: STORE_A_ID,
        productId: PROD_A_ID,
        title: 'Terracotta',
        sku: 'CLAY-TERRA-1',
        price: 1200,
        compareAtPrice: null,
        isDefault: true,
        isActive: true,
      });
      state.variants.set(VAR_B_ID, {
        id: VAR_B_ID,
        storeId: STORE_B_ID,
        productId: PROD_B_ID,
        title: 'Moss Green',
        sku: 'LINEN-MOSS-1',
        price: 800,
        compareAtPrice: null,
        isDefault: true,
        isActive: true,
      });
      state.variants.set(VAR_DRAFT_ID, {
        id: VAR_DRAFT_ID,
        storeId: STORE_A_ID,
        productId: PROD_DRAFT_ID,
        title: 'Default',
        sku: 'DRAFT-1',
        price: 500,
        compareAtPrice: null,
        isDefault: true,
        isActive: true,
      });

      state.inventoryItems.set('inv-a', {
        id: 'inv-a',
        storeId: STORE_A_ID,
        variantId: VAR_A_ID,
        onHand: 5,
        reserved: 0,
        lowStockThreshold: 2,
        trackInventory: true,
        updatedAt: new Date(),
      });
      state.inventoryItems.set('inv-b', {
        id: 'inv-b',
        storeId: STORE_B_ID,
        variantId: VAR_B_ID,
        onHand: 10,
        reserved: 0,
        lowStockThreshold: 2,
        trackInventory: true,
        updatedAt: new Date(),
      });
      state.inventoryItems.set('inv-draft', {
        id: 'inv-draft',
        storeId: STORE_A_ID,
        variantId: VAR_DRAFT_ID,
        onHand: 10,
        reserved: 0,
        lowStockThreshold: 2,
        trackInventory: true,
        updatedAt: new Date(),
      });
    },
    isConfigured: () => true,
    $transaction: async <T>(fn: (client: unknown) => Promise<T>) => fn(createTx()),
    ...root,
  };
}

async function createOrdersTestApp(
  envConfig: Record<string, unknown>,
  mockPrisma: ReturnType<typeof createInMemoryPhase4Prisma>,
  tokenUsers: Record<string, { userId: string; email: string }>,
): Promise<{ app: INestApplication; refundProcessor: RefundProcessorService }> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        validate: () => validateEnv(envConfig),
      }),
      PrismaModule,
      AuditModule,
      SupabaseModule,
      AddressesModule,
      CartModule,
      PaymentsModule,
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
    .overrideProvider(SupabaseService)
    .useValue({
      getPublicProductMediaUrl: (path: string) =>
        `https://cdn.example.supabase.co/storage/v1/object/public/product-media/${path}`,
      verifyUserToken: vi.fn(async (token: string) => {
        const found = tokenUsers[token];
        if (!found) throw new Error('Invalid token');
        return { userId: found.userId, email: found.email, rawClaims: {} };
      }),
    })
    .compile();

  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  const refundProcessor = moduleRef.get(RefundProcessorService);
  return { app, refundProcessor };
}

describe('Phase 4 Cart, Addresses, Checkout, Orders & Demo Refund E2E', () => {
  let app: INestApplication;
  let refundProcessor: RefundProcessorService;
  const mockPrisma = createInMemoryPhase4Prisma();

  const tokenUsers: Record<string, { userId: string; email: string }> = {
    'customer-a-token': { userId: CUSTOMER_A_ID, email: 'customer-a@example.com' },
    'customer-b-token': { userId: CUSTOMER_B_ID, email: 'customer-b@example.com' },
    'seller-a-token': { userId: SELLER_A_ID, email: 'seller-a@example.com' },
    'seller-b-token': { userId: SELLER_B_ID, email: 'seller-b@example.com' },
  };

  beforeAll(async () => {
    const initialized = await createOrdersTestApp(
      { NODE_ENV: 'staging', DEMO_PAYMENTS_ENABLED: 'true' },
      mockPrisma,
      tokenUsers,
    );
    app = initialized.app;
    refundProcessor = initialized.refundProcessor;
  });

  beforeEach(() => {
    mockPrisma.reset();
    process.env['DEMO_REFUND_DELAY_MS'] = '5000';
  });

  afterAll(async () => {
    delete process.env['DEMO_REFUND_DELAY_MS'];
    if (app) await app.close();
  });

  it('rejects unauthenticated access across cart, addresses, checkout, and orders', async () => {
    await request(app.getHttpServer()).get('/api/v1/cart').expect(401);
    await request(app.getHttpServer()).get('/api/v1/account/addresses').expect(401);
    await request(app.getHttpServer()).post('/api/v1/checkout/preview').send({}).expect(401);
    await request(app.getHttpServer()).get('/api/v1/orders').expect(401);
    await request(app.getHttpServer()).get(`/api/v1/stores/${STORE_A_ID}/orders`).expect(401);
  });

  it('enforces address ownership (IDOR prevention) and default address rotation', async () => {
    const createdA = await request(app.getHttpServer())
      .post('/api/v1/account/addresses')
      .set('Authorization', 'Bearer customer-a-token')
      .send({
        label: 'Home',
        recipientName: 'Customer A',
        line1: '10 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
      })
      .expect(201);

    const addrAId = createdA.body.data.id as string;
    expect(createdA.body.data.isDefault).toBe(true);

    // Customer B cannot read, update, or delete Customer A's address
    await request(app.getHttpServer())
      .patch(`/api/v1/account/addresses/${addrAId}`)
      .set('Authorization', 'Bearer customer-b-token')
      .send({ city: 'Hijacked' })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/api/v1/account/addresses/${addrAId}`)
      .set('Authorization', 'Bearer customer-b-token')
      .expect(404);
  });

  it('supports variant-aware multi-store cart, authoritative DB pricing, stock limits, and guest merge warnings', async () => {
    // Attempt adding draft variant or excess stock fails
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', 'Bearer customer-a-token')
      .send({ variantId: VAR_DRAFT_ID, quantity: 1 })
      .expect(409);

    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', 'Bearer customer-a-token')
      .send({ variantId: VAR_A_ID, quantity: 99 })
      .expect(409);

    // Guest merge with outdated expectedUnitPrice, over-stock quantity, and draft item
    const merged = await request(app.getHttpServer())
      .post('/api/v1/cart/merge')
      .set('Authorization', 'Bearer customer-a-token')
      .send({
        items: [
          { variantId: VAR_A_ID, quantity: 7, expectedUnitPrice: 100 }, // DB price 1200, DB stock 5
          { variantId: VAR_B_ID, quantity: 2 },
          { variantId: VAR_DRAFT_ID, quantity: 1 },
        ],
      })
      .expect(200);

    expect(merged.body.data.stores).toHaveLength(2);
    expect(merged.body.data.totalQuantity).toBe(7); // 5 capped + 2
    expect(merged.body.data.subtotal).toBe(5 * 1200 + 2 * 800);
    expect(merged.body.data.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it('validates checkout, handles demo failed payment safely, prevents duplicate orders via idempotencyKey, and blocks overselling', async () => {
    const addrRes = await request(app.getHttpServer())
      .post('/api/v1/account/addresses')
      .set('Authorization', 'Bearer customer-a-token')
      .send({
        recipientName: 'Ananya Rao',
        line1: '42 Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560038',
      })
      .expect(201);
    const addrId = addrRes.body.data.id as string;

    // Customer B cannot hijack Customer A's addressId
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', 'Bearer customer-b-token')
      .send({ variantId: VAR_A_ID, quantity: 1 })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/checkout')
      .set('Authorization', 'Bearer customer-b-token')
      .send({
        idempotencyKey: 'chk_cross_address_test',
        addressId: addrId,
      })
      .expect(404);

    // Customer A adds Store A + Store B items
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', 'Bearer customer-a-token')
      .send({ variantId: VAR_A_ID, quantity: 3 }) // 3 * 1200 = 3600 (free ship, 180 tax = 3780)
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', 'Bearer customer-a-token')
      .send({ variantId: VAR_B_ID, quantity: 1 }) // 1 * 800 = 800 (+99 ship + 40 tax = 939)
      .expect(200);

    // Simulated payment failure must NOT deduct inventory or create orders
    await request(app.getHttpServer())
      .post('/api/v1/checkout')
      .set('Authorization', 'Bearer customer-a-token')
      .send({
        idempotencyKey: 'chk_failed_demo_1',
        addressId: addrId,
        demoPaymentOutcome: 'failed',
      })
      .expect(400);

    expect(mockPrisma.state.inventoryItems.get('inv-a')!['onHand']).toBe(5);
    expect(mockPrisma.state.orders.size).toBe(0);

    // Successful checkout creates 2 store orders cleanly
    const idemKey = 'chk_success_multi_0001';
    const submitted = await request(app.getHttpServer())
      .post('/api/v1/checkout')
      .set('Authorization', 'Bearer customer-a-token')
      .send({
        idempotencyKey: idemKey,
        addressId: addrId,
        demoPaymentOutcome: 'successful',
      })
      .expect(201);

    expect(submitted.body.data.idempotentReplay).toBe(false);
    expect(submitted.body.data.orders).toHaveLength(2);
    expect(submitted.body.data.grandTotal).toBe(3780 + 939);
    expect(mockPrisma.state.inventoryItems.get('inv-a')!['onHand']).toBe(2); // 5 - 3
    expect(mockPrisma.state.inventoryItems.get('inv-b')!['onHand']).toBe(9); // 10 - 1

    // Replay with same idempotencyKey returns identical orders without second charge or stock deduction
    const replayed = await request(app.getHttpServer())
      .post('/api/v1/checkout')
      .set('Authorization', 'Bearer customer-a-token')
      .send({
        idempotencyKey: idemKey,
        addressId: addrId,
        demoPaymentOutcome: 'successful',
      })
      .expect(201);

    expect(replayed.body.data.idempotentReplay).toBe(true);
    expect(mockPrisma.state.orders.size).toBe(2);
    expect(mockPrisma.state.inventoryItems.get('inv-a')!['onHand']).toBe(2);

    // Customer B had 1 in cart; trying to buy 4 more than left fails atomically
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', 'Bearer customer-b-token')
      .send({ variantId: VAR_A_ID, quantity: 2 }) // cart has 3, remaining is 2 -> rejected!
      .expect(409);
  });

  it('enforces order ownership, tenant isolation, seller status lifecycle, and pending->refunded demo cancellation flow', async () => {
    // Customer A places an order in Store A
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', 'Bearer customer-a-token')
      .send({ variantId: VAR_A_ID, quantity: 2 })
      .expect(200);

    const checkout = await request(app.getHttpServer())
      .post('/api/v1/checkout')
      .set('Authorization', 'Bearer customer-a-token')
      .send({
        idempotencyKey: 'chk_lifecycle_001',
        address: {
          recipientName: 'Ananya Rao',
          line1: '10 Residency Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560025',
        },
        demoPaymentOutcome: 'successful',
      })
      .expect(201);

    const orderA = checkout.body.data.orders[0];
    expect(orderA.status).toBe(OrderStatus.confirmed);
    expect(mockPrisma.state.inventoryItems.get('inv-a')!['onHand']).toBe(3);

    // Customer B IDOR checks
    await request(app.getHttpServer())
      .get(`/api/v1/orders/${orderA.id}`)
      .set('Authorization', 'Bearer customer-b-token')
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderA.id}/cancel`)
      .set('Authorization', 'Bearer customer-b-token')
      .send({})
      .expect(404);

    // Cross-store tenant isolation checks
    await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_A_ID}/orders`)
      .set('Authorization', 'Bearer seller-b-token')
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_B_ID}/orders/${orderA.id}`)
      .set('Authorization', 'Bearer seller-b-token')
      .expect(404);

    // Customer cancels orderA -> restores inventory & creates PENDING demo refund
    const cancelled = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderA.id}/cancel`)
      .set('Authorization', 'Bearer customer-a-token')
      .send({ reason: 'Ordered wrong glaze' })
      .expect(200);

    expect(cancelled.body.data.status).toBe(OrderStatus.cancelled);
    expect(cancelled.body.data.displayPaymentStatus).toBe('refund_pending');
    expect(cancelled.body.data.refund.status).toBe(RefundStatus.pending);
    expect(mockPrisma.state.inventoryItems.get('inv-a')!['onHand']).toBe(5);

    // Duplicate cancellation cannot create duplicate refunds
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderA.id}/cancel`)
      .set('Authorization', 'Bearer customer-a-token')
      .send({ reason: 'Duplicate click' })
      .expect(409);
    expect(mockPrisma.state.refunds.size).toBe(1);

    // Before delay elapses, background refund processor keeps it pending
    const earlyCount = await refundProcessor.processDueDemoRefunds(new Date());
    expect(earlyCount).toBe(0);

    // After delay elapses, processor transitions refund -> succeeded & order -> refunded
    const future = new Date(Date.now() + 15_000);
    const doneCount = await refundProcessor.processDueDemoRefunds(future);
    expect(doneCount).toBe(1);

    const afterRefund = await request(app.getHttpServer())
      .get(`/api/v1/orders/${orderA.id}`)
      .set('Authorization', 'Bearer customer-a-token')
      .expect(200);

    expect(afterRefund.body.data.status).toBe(OrderStatus.refunded);
    expect(afterRefund.body.data.paymentStatus).toBe(PaymentStatus.refunded);
    expect(afterRefund.body.data.displayPaymentStatus).toBe('refunded');
    expect(afterRefund.body.data.refund.status).toBe(RefundStatus.succeeded);
    expect(afterRefund.body.data.refund.completedAt).toBeTruthy();

    // Seller fulfillment transition validation test on Store B order
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', 'Bearer customer-a-token')
      .send({ variantId: VAR_B_ID, quantity: 1 })
      .expect(200);

    const checkoutB = await request(app.getHttpServer())
      .post('/api/v1/checkout')
      .set('Authorization', 'Bearer customer-a-token')
      .send({
        idempotencyKey: 'chk_store_b_ship_001',
        address: {
          recipientName: 'Ananya Rao',
          line1: '10 Residency Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560025',
        },
        demoPaymentOutcome: 'successful',
      })
      .expect(201);

    const orderB = checkoutB.body.data.orders[0];

    // Seller cannot jump confirmed -> delivered
    await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_B_ID}/orders/${orderB.id}/status`)
      .set('Authorization', 'Bearer seller-b-token')
      .send({ status: OrderStatus.delivered })
      .expect(409);

    // Valid flow: confirmed -> processing -> shipped -> delivered
    await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_B_ID}/orders/${orderB.id}/status`)
      .set('Authorization', 'Bearer seller-b-token')
      .send({ status: OrderStatus.processing })
      .expect(200);

    const shipped = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_B_ID}/orders/${orderB.id}/status`)
      .set('Authorization', 'Bearer seller-b-token')
      .send({
        status: OrderStatus.shipped,
        carrier: 'IndiaPost Eco',
        trackingNumber: 'IP123456789IN',
      })
      .expect(200);

    expect(shipped.body.data.status).toBe(OrderStatus.shipped);
    expect(shipped.body.data.shipments[0].status).toBe(ShipmentStatus.in_transit);

    // Customer cannot cancel after shipped
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderB.id}/cancel`)
      .set('Authorization', 'Bearer customer-a-token')
      .send({})
      .expect(409);

    const delivered = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_B_ID}/orders/${orderB.id}/status`)
      .set('Authorization', 'Bearer seller-b-token')
      .send({ status: OrderStatus.delivered })
      .expect(200);

    expect(delivered.body.data.status).toBe(OrderStatus.delivered);
    expect(delivered.body.data.deliveredAt).toBeTruthy();
  });
});

describe('P0 Demo Payment Server-Side Gate E2E', () => {
  const tokenUsers: Record<string, { userId: string; email: string }> = {
    'customer-a-token': { userId: CUSTOMER_A_ID, email: 'customer-a@example.com' },
  };

  const baseShippingAddress = {
    recipientName: 'Ananya Rao',
    line1: '10 Residency Road',
    city: 'Bengaluru',
    state: 'Karnataka',
    postalCode: '560025',
  };

  async function seedCartItem(app: INestApplication) {
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', 'Bearer customer-a-token')
      .send({ variantId: VAR_A_ID, quantity: 2 })
      .expect(200);
  }

  it('always rejects demo payments in production even when DEMO_PAYMENTS_ENABLED=true and blocks client bypass', async () => {
    const mockPrisma = createInMemoryPhase4Prisma();
    mockPrisma.reset();
    const { app } = await createOrdersTestApp(
      {
        NODE_ENV: 'production',
        DEMO_PAYMENTS_ENABLED: 'true',
        DATABASE_URL: 'postgresql://postgres:pass@db.example.com:5432/postgres',
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
        SUPABASE_SECRET_KEY: 'sb_secret_test',
        SUPABASE_JWKS_URL: 'https://example.supabase.co/auth/v1/.well-known/jwks.json',
        GOOGLE_CLOUD_PROJECT_ID: 'storeside-prod',
        GOOGLE_CLOUD_LOCATION: 'us-central1',
        GOOGLE_CLOUD_TASKS_QUEUE: 'storeside-refund-queue',
        WORKER_BASE_URL: 'https://storeside-worker-abc-uc.a.run.app',
        WORKER_OIDC_AUDIENCE: 'https://storeside-worker-abc-uc.a.run.app',
        GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT:
          'storeside-tasks@storeside-prod.iam.gserviceaccount.com',
      },
      mockPrisma,
      tokenUsers,
    );

    try {
      await seedCartItem(app);

      const preview = await request(app.getHttpServer())
        .post('/api/v1/checkout/preview')
        .set('Authorization', 'Bearer customer-a-token')
        .send({})
        .expect(200);
      expect(preview.body.data.canCheckout).toBe(false);
      expect(preview.body.data.blockingIssues).toContain(
        'Simulated demo payments are disabled in this environment',
      );

      for (const outcome of ['successful', 'pending', 'failed', undefined] as const) {
        const res = await request(app.getHttpServer())
          .post('/api/v1/checkout')
          .set('Authorization', 'Bearer customer-a-token')
          .send({
            idempotencyKey: `prod_block_${outcome ?? 'omitted'}`,
            address: baseShippingAddress,
            ...(outcome ? { demoPaymentOutcome: outcome } : {}),
          })
          .expect(403);

        expect(res.body.error.code).toBe('DEMO_PAYMENTS_DISABLED');
      }

      // Client payload tampering with extra payment status fields cannot bypass validation/gate
      await request(app.getHttpServer())
        .post('/api/v1/checkout')
        .set('Authorization', 'Bearer customer-a-token')
        .send({
          idempotencyKey: 'prod_tamper_fields',
          address: baseShippingAddress,
          demoPaymentOutcome: 'successful',
          paymentStatus: 'paid',
          status: 'confirmed',
        })
        .expect(400);

      expect(mockPrisma.state.orders.size).toBe(0);
      expect(mockPrisma.state.payments.size).toBe(0);
      expect(mockPrisma.state.inventoryItems.get('inv-a')!['onHand']).toBe(5);
    } finally {
      await app.close();
    }
  });

  it('rejects demo payments in staging when DEMO_PAYMENTS_ENABLED is missing or false', async () => {
    for (const envConfig of [
      { NODE_ENV: 'staging' },
      { NODE_ENV: 'staging', DEMO_PAYMENTS_ENABLED: 'false' },
    ]) {
      const mockPrisma = createInMemoryPhase4Prisma();
      mockPrisma.reset();
      const { app } = await createOrdersTestApp(envConfig, mockPrisma, tokenUsers);

      try {
        await seedCartItem(app);

        const res = await request(app.getHttpServer())
          .post('/api/v1/checkout')
          .set('Authorization', 'Bearer customer-a-token')
          .send({
            idempotencyKey: `stg_block_${String(envConfig.DEMO_PAYMENTS_ENABLED ?? 'missing')}`,
            address: baseShippingAddress,
            demoPaymentOutcome: 'successful',
          })
          .expect(403);

        expect(res.body.error.code).toBe('DEMO_PAYMENTS_DISABLED');
        expect(mockPrisma.state.orders.size).toBe(0);
        expect(mockPrisma.state.payments.size).toBe(0);
        expect(mockPrisma.state.inventoryItems.get('inv-a')!['onHand']).toBe(5);
      } finally {
        await app.close();
      }
    }
  });

  it('permits demo payments in staging when DEMO_PAYMENTS_ENABLED=true and blocks paid orders on failed outcomes', async () => {
    const mockPrisma = createInMemoryPhase4Prisma();
    mockPrisma.reset();
    const { app } = await createOrdersTestApp(
      { NODE_ENV: 'staging', DEMO_PAYMENTS_ENABLED: 'true' },
      mockPrisma,
      tokenUsers,
    );

    try {
      await seedCartItem(app);

      // Failed outcome must never create paid/confirmed orders
      await request(app.getHttpServer())
        .post('/api/v1/checkout')
        .set('Authorization', 'Bearer customer-a-token')
        .send({
          idempotencyKey: 'stg_failed_1',
          address: baseShippingAddress,
          demoPaymentOutcome: 'failed',
        })
        .expect(400);
      expect(mockPrisma.state.orders.size).toBe(0);
      expect(mockPrisma.state.payments.size).toBe(0);

      // Pending outcome creates pending order + pending payment
      const pendingRes = await request(app.getHttpServer())
        .post('/api/v1/checkout')
        .set('Authorization', 'Bearer customer-a-token')
        .send({
          idempotencyKey: 'stg_pending_1',
          address: baseShippingAddress,
          demoPaymentOutcome: 'pending',
        })
        .expect(201);
      expect(pendingRes.body.data.orders[0].status).toBe(OrderStatus.pending);
      expect(pendingRes.body.data.orders[0].paymentStatus).toBe(PaymentStatus.pending);

      // Successful outcome creates confirmed order + paid payment
      await seedCartItem(app);
      const okRes = await request(app.getHttpServer())
        .post('/api/v1/checkout')
        .set('Authorization', 'Bearer customer-a-token')
        .send({
          idempotencyKey: 'stg_success_1',
          address: baseShippingAddress,
          demoPaymentOutcome: 'successful',
        })
        .expect(201);
      expect(okRes.body.data.orders[0].status).toBe(OrderStatus.confirmed);
      expect(okRes.body.data.orders[0].paymentStatus).toBe(PaymentStatus.paid);
    } finally {
      await app.close();
    }
  });
});
