import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  CartStatus,
  CheckoutSessionStatus,
  CouponDiscountType,
  PlatformRole,
  Prisma,
  ProductStatus,
  StockReservationStatus,
  StoreStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.setup';
import { ERROR_CODES } from '../src/common/constants/error-codes';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { PlatformAdminGuard } from '../src/common/guards/platform-admin.guard';
import { StoreMemberGuard } from '../src/common/guards/store-member.guard';
import { validateEnv } from '../src/config/env.validation';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { AuditModule } from '../src/modules/audit/audit.module';
import { CartModule } from '../src/modules/cart/cart.module';
import { CheckoutModule } from '../src/modules/checkout/checkout.module';
import { InventoryModule } from '../src/modules/inventory/inventory.module';
import { SupabaseModule } from '../src/modules/supabase/supabase.module';
import { SupabaseService } from '../src/modules/supabase/supabase.service';

const CUSTOMER_1_USER_ID = '11100000-0000-4000-8000-000000000001';
const CUSTOMER_2_USER_ID = '11100000-0000-4000-8000-000000000002';

const STORE_A_ID = '22200000-0000-4000-8000-000000000001';
const STORE_B_ID = '22200000-0000-4000-8000-000000000002';
const SUSPENDED_STORE_ID = '22200000-0000-4000-8000-000000000003';

const PRODUCT_TRACKED_ID = '33300000-0000-4000-8000-000000000001';
const PRODUCT_DIGITAL_ID = '33300000-0000-4000-8000-000000000002';
const PRODUCT_UNINIT_ID = '33300000-0000-4000-8000-000000000003';
const PRODUCT_B_ID = '33300000-0000-4000-8000-000000000004';

const VARIANT_TRACKED_ID = '44400000-0000-4000-8000-000000000001';
const VARIANT_UNTRACKED_FLAG_ID = '44400000-0000-4000-8000-000000000002';
const VARIANT_DIGITAL_ID = '44400000-0000-4000-8000-000000000003';
const VARIANT_UNINIT_TRACKED_ID = '44400000-0000-4000-8000-000000000004';
const VARIANT_INACTIVE_ID = '44400000-0000-4000-8000-000000000005';
const VARIANT_B_ID = '44400000-0000-4000-8000-000000000006';

const INV_TRACKED_ID = '55500000-0000-4000-8000-000000000001';
const INV_UNTRACKED_FLAG_ID = '55500000-0000-4000-8000-000000000002';

const ADDRESS_CUST1_ID = '66600000-0000-4000-8000-000000000001';
const CUSTOMER_1_ID = '77700000-0000-4000-8000-000000000001';

const COUPON_SAVE10_ID = '88800000-0000-4000-8000-000000000001';
const COUPON_EXPIRED_ID = '88800000-0000-4000-8000-000000000002';

function makeUniqueError(target: string): Error & { code: string; meta: { target: string[] } } {
  const err = new Error(`Unique constraint violation on ${target}`) as Error & {
    code: string;
    meta: { target: string[] };
  };
  err.code = 'P2002';
  err.meta = { target: [target] };
  return err;
}

function createCartCheckoutPrisma() {
  interface StoreRow {
    id: string;
    ownerId: string;
    name: string;
    slug: string;
    status: StoreStatus;
    defaultCurrency: string;
    settings: Prisma.JsonValue;
  }

  interface CustomerRow {
    id: string;
    storeId: string;
    userId: string | null;
    email: string;
    fullName: string | null;
  }

  interface CustomerAddressRow {
    id: string;
    storeId: string;
    customerId: string;
    recipientName: string;
    phone: string | null;
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    postalCode: string;
    countryCode: string;
  }

  interface ProductRow {
    id: string;
    storeId: string;
    title: string;
    slug: string;
    status: ProductStatus;
    currency?: string;
    metadata: Prisma.JsonValue;
    deletedAt: Date | null;
  }

  interface VariantRow {
    id: string;
    storeId: string;
    productId: string;
    title: string;
    sku: string;
    price: Prisma.Decimal;
    isActive: boolean;
  }

  interface InventoryItemRow {
    id: string;
    storeId: string;
    variantId: string;
    onHand: number;
    reserved: number;
    available: number;
    trackInventory: boolean;
    lowStockThreshold: number;
    createdAt: Date;
    updatedAt: Date;
  }

  interface CartRow {
    id: string;
    storeId: string;
    customerId: string | null;
    sessionToken: string | null;
    currency: string;
    status: CartStatus;
    expiresAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }

  interface CartItemRow {
    id: string;
    storeId: string;
    cartId: string;
    variantId: string;
    quantity: number;
    unitPriceSnapshot: Prisma.Decimal | null;
    createdAt: Date;
    updatedAt: Date;
  }

  interface CouponRow {
    id: string;
    storeId: string;
    code: string;
    discountType: CouponDiscountType;
    discountValue: Prisma.Decimal;
    minOrderAmount: Prisma.Decimal | null;
    maxDiscountAmount: Prisma.Decimal | null;
    usageLimit: number | null;
    usageCount: number;
    startsAt: Date | null;
    endsAt: Date | null;
    isActive: boolean;
  }

  interface CheckoutSessionRow {
    id: string;
    storeId: string;
    cartId: string;
    customerId: string | null;
    userId?: string | null;
    couponId: string | null;
    shippingAddressId: string | null;
    subtotal: Prisma.Decimal;
    discountTotal: Prisma.Decimal;
    taxTotal: Prisma.Decimal;
    shippingTotal: Prisma.Decimal;
    grandTotal: Prisma.Decimal;
    currency: string;
    status: CheckoutSessionStatus;
    idempotencyKey: string | null;
    requestFingerprint: string | null;
    customerEmail: string | null;
    shippingAddress: Prisma.JsonValue | null;
    shippingAddressSnapshot?: Prisma.JsonValue | null;
    billingAddress: Prisma.JsonValue | null;
    notes: string | null;
    expiresAt: Date;
    createdAt: Date;
    updatedAt: Date;
  }

  interface ReservationGroupRow {
    id: string;
    storeId: string;
    checkoutSessionId: string | null;
    idempotencyKey: string;
    requestFingerprint: string;
    referenceType: string | null;
    referenceId: string | null;
    status: StockReservationStatus;
    expiresAt: Date;
    confirmedAt: Date | null;
    releasedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }

  interface ReservationRow {
    id: string;
    storeId: string;
    groupId: string;
    inventoryItemId: string;
    checkoutSessionId: string | null;
    quantity: number;
    status: StockReservationStatus;
    expiresAt: Date;
    confirmedAt: Date | null;
    releasedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }

  const users = new Map([
    [
      CUSTOMER_1_USER_ID,
      {
        id: CUSTOMER_1_USER_ID,
        email: 'customer1@example.com',
        fullName: 'Customer One',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ],
    [
      CUSTOMER_2_USER_ID,
      {
        id: CUSTOMER_2_USER_ID,
        email: 'customer2@example.com',
        fullName: 'Customer Two',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ],
  ]);

  let db!: {
    stores: Map<string, StoreRow>;
    customers: Map<string, CustomerRow>;
    customerAddresses: Map<string, CustomerAddressRow>;
    products: Map<string, ProductRow>;
    variants: Map<string, VariantRow>;
    inventoryItems: Map<string, InventoryItemRow>;
    carts: Map<string, CartRow>;
    cartItems: Map<string, CartItemRow>;
    coupons: Map<string, CouponRow>;
    checkoutSessions: Map<string, CheckoutSessionRow>;
    reservationGroups: Map<string, ReservationGroupRow>;
    reservations: Map<string, ReservationRow>;
    auditLogs: Array<Record<string, unknown>>;
  };

  let txLock = Promise.resolve();

  function reset() {
    const now = new Date();
    db = {
      stores: new Map([
        [
          STORE_A_ID,
          {
            id: STORE_A_ID,
            ownerId: CUSTOMER_1_USER_ID,
            name: 'Store A',
            slug: 'store-a',
            status: StoreStatus.active,
            defaultCurrency: 'INR',
            settings: {},
          },
        ],
        [
          STORE_B_ID,
          {
            id: STORE_B_ID,
            ownerId: CUSTOMER_2_USER_ID,
            name: 'Store B',
            slug: 'store-b',
            status: StoreStatus.active,
            defaultCurrency: 'INR',
            settings: {
              checkout: {
                shippingFlatRate: '50.00',
                freeShippingThreshold: '1000.00',
                taxRatePercent: '18',
              },
            },
          },
        ],
        [
          SUSPENDED_STORE_ID,
          {
            id: SUSPENDED_STORE_ID,
            ownerId: CUSTOMER_1_USER_ID,
            name: 'Suspended Store',
            slug: 'suspended-store',
            status: StoreStatus.suspended,
            defaultCurrency: 'INR',
            settings: {},
          },
        ],
      ]),
      customers: new Map([
        [
          CUSTOMER_1_ID,
          {
            id: CUSTOMER_1_ID,
            storeId: STORE_A_ID,
            userId: CUSTOMER_1_USER_ID,
            email: 'customer1@example.com',
            fullName: 'Customer One',
          },
        ],
      ]),
      customerAddresses: new Map([
        [
          ADDRESS_CUST1_ID,
          {
            id: ADDRESS_CUST1_ID,
            storeId: STORE_A_ID,
            customerId: CUSTOMER_1_ID,
            recipientName: 'Customer One',
            phone: '+919999999999',
            line1: '10 Residency Road',
            line2: null,
            city: 'Bengaluru',
            state: 'KA',
            postalCode: '560025',
            countryCode: 'IN',
          },
        ],
      ]),
      products: new Map([
        [
          PRODUCT_TRACKED_ID,
          {
            id: PRODUCT_TRACKED_ID,
            storeId: STORE_A_ID,
            title: 'Ceramic Mug',
            slug: 'ceramic-mug',
            status: ProductStatus.active,
            metadata: {},
            deletedAt: null,
          },
        ],
        [
          PRODUCT_DIGITAL_ID,
          {
            id: PRODUCT_DIGITAL_ID,
            storeId: STORE_A_ID,
            title: 'Digital Guide',
            slug: 'digital-guide',
            status: ProductStatus.active,
            metadata: {},
            deletedAt: null,
          },
        ],
        [
          PRODUCT_UNINIT_ID,
          {
            id: PRODUCT_UNINIT_ID,
            storeId: STORE_A_ID,
            title: 'Tracked But Missing Inv',
            slug: 'tracked-missing-inv',
            status: ProductStatus.active,
            metadata: { trackInventory: true },
            deletedAt: null,
          },
        ],
        [
          PRODUCT_B_ID,
          {
            id: PRODUCT_B_ID,
            storeId: STORE_B_ID,
            title: 'Store B Lamp',
            slug: 'store-b-lamp',
            status: ProductStatus.active,
            metadata: {},
            deletedAt: null,
          },
        ],
      ]),
      variants: new Map([
        [
          VARIANT_TRACKED_ID,
          {
            id: VARIANT_TRACKED_ID,
            storeId: STORE_A_ID,
            productId: PRODUCT_TRACKED_ID,
            title: 'Standard White',
            sku: 'MUG-WHT',
            price: new Prisma.Decimal('19.99'),
            isActive: true,
          },
        ],
        [
          VARIANT_UNTRACKED_FLAG_ID,
          {
            id: VARIANT_UNTRACKED_FLAG_ID,
            storeId: STORE_A_ID,
            productId: PRODUCT_TRACKED_ID,
            title: 'Gift Wrap Option',
            sku: 'GIFT-WRAP',
            price: new Prisma.Decimal('5.00'),
            isActive: true,
          },
        ],
        [
          VARIANT_DIGITAL_ID,
          {
            id: VARIANT_DIGITAL_ID,
            storeId: STORE_A_ID,
            productId: PRODUCT_DIGITAL_ID,
            title: 'PDF Edition',
            sku: 'EBOOK-01',
            price: new Prisma.Decimal('10.00'),
            isActive: true,
          },
        ],
        [
          VARIANT_UNINIT_TRACKED_ID,
          {
            id: VARIANT_UNINIT_TRACKED_ID,
            storeId: STORE_A_ID,
            productId: PRODUCT_UNINIT_ID,
            title: 'Default',
            sku: 'UNINIT-01',
            price: new Prisma.Decimal('40.00'),
            isActive: true,
          },
        ],
        [
          VARIANT_INACTIVE_ID,
          {
            id: VARIANT_INACTIVE_ID,
            storeId: STORE_A_ID,
            productId: PRODUCT_TRACKED_ID,
            title: 'Discontinued',
            sku: 'MUG-OLD',
            price: new Prisma.Decimal('15.00'),
            isActive: false,
          },
        ],
        [
          VARIANT_B_ID,
          {
            id: VARIANT_B_ID,
            storeId: STORE_B_ID,
            productId: PRODUCT_B_ID,
            title: 'Brass',
            sku: 'LAMP-BRS',
            price: new Prisma.Decimal('200.00'),
            isActive: true,
          },
        ],
      ]),
      inventoryItems: new Map([
        [
          INV_TRACKED_ID,
          {
            id: INV_TRACKED_ID,
            storeId: STORE_A_ID,
            variantId: VARIANT_TRACKED_ID,
            onHand: 5,
            reserved: 0,
            available: 5,
            trackInventory: true,
            lowStockThreshold: 2,
            createdAt: now,
            updatedAt: now,
          },
        ],
        [
          INV_UNTRACKED_FLAG_ID,
          {
            id: INV_UNTRACKED_FLAG_ID,
            storeId: STORE_A_ID,
            variantId: VARIANT_UNTRACKED_FLAG_ID,
            onHand: 0,
            reserved: 0,
            available: 0,
            trackInventory: false,
            lowStockThreshold: 0,
            createdAt: now,
            updatedAt: now,
          },
        ],
      ]),
      carts: new Map(),
      cartItems: new Map(),
      coupons: new Map([
        [
          COUPON_SAVE10_ID,
          {
            id: COUPON_SAVE10_ID,
            storeId: STORE_A_ID,
            code: 'SAVE10',
            discountType: CouponDiscountType.percentage,
            discountValue: new Prisma.Decimal('10.00'),
            minOrderAmount: new Prisma.Decimal('20.00'),
            maxDiscountAmount: new Prisma.Decimal('50.00'),
            usageLimit: 10,
            usageCount: 2,
            startsAt: new Date(now.getTime() - 86_400_000),
            endsAt: new Date(now.getTime() + 86_400_000),
            isActive: true,
          },
        ],
        [
          COUPON_EXPIRED_ID,
          {
            id: COUPON_EXPIRED_ID,
            storeId: STORE_A_ID,
            code: 'EXPIRED',
            discountType: CouponDiscountType.fixed_amount,
            discountValue: new Prisma.Decimal('10.00'),
            minOrderAmount: null,
            maxDiscountAmount: null,
            usageLimit: null,
            usageCount: 0,
            startsAt: null,
            endsAt: new Date(now.getTime() - 1000),
            isActive: true,
          },
        ],
      ]),
      checkoutSessions: new Map(),
      reservationGroups: new Map(),
      reservations: new Map(),
      auditLogs: [],
    };
  }

  reset();

  function applyInvChecks(row: InventoryItemRow): InventoryItemRow {
    if (row.onHand < 0 || row.reserved < 0 || row.reserved > row.onHand) {
      throw new Error('CHECK constraint violation on inventory_items');
    }
    return { ...row, available: row.onHand - row.reserved };
  }

  function hydrateVariant(v: VariantRow) {
    const product = db.products.get(v.productId)!;
    const inventoryItem =
      Array.from(db.inventoryItems.values()).find((i) => i.variantId === v.id) ?? null;
    return { ...v, product, inventoryItem };
  }

  function hydrateCart(cart: CartRow) {
    const items = Array.from(db.cartItems.values())
      .filter((i) => i.cartId === cart.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((item) => ({
        ...item,
        variant: hydrateVariant(db.variants.get(item.variantId)!),
      }));
    return { ...cart, items };
  }

  function hydrateGroup(group: ReservationGroupRow) {
    const items = Array.from(db.reservations.values())
      .filter((r) => r.groupId === group.id)
      .map((r) => {
        const inv = db.inventoryItems.get(r.inventoryItemId)!;
        const variant = db.variants.get(inv.variantId)!;
        const product = db.products.get(variant.productId)!;
        return {
          ...r,
          inventoryItem: {
            ...inv,
            variant: {
              ...variant,
              product: { id: product.id, title: product.title, slug: product.slug },
            },
          },
        };
      });
    return { ...group, items };
  }

  function hydrateCheckout(cs: CheckoutSessionRow, includeCart = false) {
    const coupon = cs.couponId ? (db.coupons.get(cs.couponId) ?? null) : null;
    const groups = Array.from(db.reservationGroups.values())
      .filter((g) => g.checkoutSessionId === cs.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 1)
      .map((g) => ({
        ...g,
        items: Array.from(db.reservations.values())
          .filter((r) => r.groupId === g.id)
          .map((r) => ({ id: r.id })),
      }));
    const cartRow = db.carts.get(cs.cartId)!;
    const cart = includeCart
      ? {
          id: cartRow.id,
          customerId: cartRow.customerId,
          sessionToken: cartRow.sessionToken,
          items: Array.from(db.cartItems.values())
            .filter((i) => i.cartId === cartRow.id)
            .map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
        }
      : undefined;
    return {
      ...cs,
      coupon: coupon ? { id: coupon.id, code: coupon.code } : null,
      stockReservationGroups: groups,
      ...(cart ? { cart } : {}),
    };
  }

  const client = {
    isConfigured: () => true,
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
    },
    store: {
      findFirst: async ({ where }: { where: { slug?: string; status?: StoreStatus } }) =>
        Array.from(db.stores.values()).find(
          (s) =>
            (!where.slug || s.slug === where.slug) && (!where.status || s.status === where.status),
        ) ?? null,
    },
    customer: {
      findFirst: async ({
        where,
      }: {
        where: { storeId: string; userId?: string; OR?: Array<Record<string, string>> };
      }) =>
        Array.from(db.customers.values()).find((c) => {
          if (c.storeId !== where.storeId) return false;
          if (where.userId && c.userId !== where.userId) return false;
          if (where.OR) {
            return where.OR.some(
              (cond) =>
                (cond['userId'] && c.userId === cond['userId']) ||
                (cond['email'] && c.email === cond['email']),
            );
          }
          return true;
        }) ?? null,
      findUnique: async ({
        where,
      }: {
        where: { storeId_email: { storeId: string; email: string } };
      }) =>
        Array.from(db.customers.values()).find(
          (c) => c.storeId === where.storeId_email.storeId && c.email === where.storeId_email.email,
        ) ?? null,
      create: async ({ data }: { data: Omit<CustomerRow, 'id'> }) => {
        const dup = Array.from(db.customers.values()).find(
          (c) =>
            (c.storeId === data.storeId && c.email === data.email) ||
            (c.storeId === data.storeId && data.userId && c.userId === data.userId),
        );
        if (dup) throw makeUniqueError('customers_store_email_unique');
        const row: CustomerRow = { id: randomUUID(), ...data };
        db.customers.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<CustomerRow> }) => {
        const existing = db.customers.get(where.id)!;
        const updated = { ...existing, ...data };
        db.customers.set(existing.id, updated);
        return updated;
      },
    },
    customerAddress: {
      findFirst: async ({
        where,
      }: {
        where: { id: string; storeId: string; customerId: string };
      }) => {
        const addr = db.customerAddresses.get(where.id);
        if (!addr || addr.storeId !== where.storeId || addr.customerId !== where.customerId) {
          return null;
        }
        return addr;
      },
    },
    productVariant: {
      findFirst: async ({ where }: { where: { id: string; storeId: string } }) => {
        const v = db.variants.get(where.id);
        if (!v || v.storeId !== where.storeId) return null;
        return hydrateVariant(v);
      },
      findMany: async ({ where }: { where: { storeId?: string; id?: { in: string[] } } }) =>
        Array.from(db.variants.values())
          .filter(
            (v) =>
              (!where.storeId || v.storeId === where.storeId) &&
              (!where.id?.in || where.id.in.includes(v.id)),
          )
          .map((v) => hydrateVariant(v)),
    },
    inventoryItem: {
      findMany: async ({ where }: { where: { storeId?: string; id?: { in: string[] } } }) =>
        Array.from(db.inventoryItems.values())
          .filter(
            (i) =>
              (!where.storeId || i.storeId === where.storeId) &&
              (!where.id?.in || where.id.in.includes(i.id)),
          )
          .map((i) => ({ ...i })),
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { reserved?: { increment?: number; decrement?: number } };
      }) => {
        const existing = db.inventoryItems.get(where.id)!;
        let nextReserved = existing.reserved;
        if (data.reserved?.increment !== undefined) nextReserved += data.reserved.increment;
        if (data.reserved?.decrement !== undefined) nextReserved -= data.reserved.decrement;
        const updated = applyInvChecks({
          ...existing,
          reserved: nextReserved,
          updatedAt: new Date(),
        });
        db.inventoryItems.set(existing.id, updated);
        return updated;
      },
    },
    cart: {
      findFirst: async ({
        where,
      }: {
        where: {
          id?: string;
          storeId: string;
          customerId?: string;
          sessionToken?: string;
          status?: CartStatus;
        };
      }) => {
        const matches = Array.from(db.carts.values())
          .filter(
            (c) =>
              c.storeId === where.storeId &&
              (where.id === undefined || c.id === where.id) &&
              (where.customerId === undefined || c.customerId === where.customerId) &&
              (where.sessionToken === undefined || c.sessionToken === where.sessionToken) &&
              (where.status === undefined || c.status === where.status),
          )
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return matches[0] ? hydrateCart(matches[0]) : null;
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const c = db.carts.get(where.id);
        if (!c) throw new Error('Cart not found');
        return hydrateCart(c);
      },
      create: async ({ data }: { data: Omit<CartRow, 'id' | 'createdAt' | 'updatedAt'> }) => {
        const now = new Date();
        const row: CartRow = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
        db.carts.set(row.id, row);
        return hydrateCart(row);
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<CartRow> }) => {
        const existing = db.carts.get(where.id)!;
        const updated = { ...existing, ...data, updatedAt: new Date() };
        db.carts.set(existing.id, updated);
        return hydrateCart(updated);
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id?: string; storeId?: string; status?: CartStatus };
        data: Partial<CartRow>;
      }) => {
        let count = 0;
        for (const [id, c] of db.carts.entries()) {
          if (where.id && c.id !== where.id) continue;
          if (where.storeId && c.storeId !== where.storeId) continue;
          if (where.status && c.status !== where.status) continue;
          db.carts.set(id, { ...c, ...data, updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
    },
    cartItem: {
      findUnique: async ({
        where,
      }: {
        where: { cartId_variantId: { cartId: string; variantId: string } };
      }) =>
        Array.from(db.cartItems.values()).find(
          (i) =>
            i.cartId === where.cartId_variantId.cartId &&
            i.variantId === where.cartId_variantId.variantId,
        ) ?? null,
      findFirst: async ({ where }: { where: { id: string; cartId: string; storeId: string } }) => {
        const item = db.cartItems.get(where.id);
        if (!item || item.cartId !== where.cartId || item.storeId !== where.storeId) return null;
        return item;
      },
      create: async ({ data }: { data: Omit<CartItemRow, 'id' | 'createdAt' | 'updatedAt'> }) => {
        const dup = Array.from(db.cartItems.values()).find(
          (i) => i.cartId === data.cartId && i.variantId === data.variantId,
        );
        if (dup) throw makeUniqueError('cart_items_cart_variant_unique');
        const now = new Date();
        const row: CartItemRow = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
        db.cartItems.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<CartItemRow> }) => {
        const existing = db.cartItems.get(where.id)!;
        const updated = { ...existing, ...data, updatedAt: new Date() };
        db.cartItems.set(existing.id, updated);
        return updated;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const existing = db.cartItems.get(where.id)!;
        db.cartItems.delete(where.id);
        return existing;
      },
      deleteMany: async ({ where }: { where: { cartId: string; storeId?: string } }) => {
        let count = 0;
        for (const [id, item] of db.cartItems.entries()) {
          if (item.cartId !== where.cartId) continue;
          if (where.storeId && item.storeId !== where.storeId) continue;
          db.cartItems.delete(id);
          count += 1;
        }
        return { count };
      },
    },
    coupon: {
      findUnique: async ({
        where,
      }: {
        where: { storeId_code: { storeId: string; code: string } };
      }) =>
        Array.from(db.coupons.values()).find(
          (c) => c.storeId === where.storeId_code.storeId && c.code === where.storeId_code.code,
        ) ?? null,
    },
    checkoutSession: {
      findFirst: async ({
        where,
        include,
      }: {
        where: { id?: string; storeId: string; idempotencyKey?: string };
        include?: Record<string, unknown>;
      }) => {
        const found = Array.from(db.checkoutSessions.values()).find(
          (cs) =>
            cs.storeId === where.storeId &&
            (where.id === undefined || cs.id === where.id) &&
            (where.idempotencyKey === undefined || cs.idempotencyKey === where.idempotencyKey),
        );
        return found ? hydrateCheckout(found, Boolean(include?.['cart'])) : null;
      },
      findMany: async ({
        where,
      }: {
        where: { storeId: string; cartId?: string; status?: CheckoutSessionStatus };
      }) =>
        Array.from(db.checkoutSessions.values()).filter(
          (cs) =>
            cs.storeId === where.storeId &&
            (where.cartId === undefined || cs.cartId === where.cartId) &&
            (where.status === undefined || cs.status === where.status),
        ),
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const found = db.checkoutSessions.get(where.id);
        if (!found) throw new Error('CheckoutSession not found');
        return hydrateCheckout(found, false);
      },
      create: async ({
        data,
      }: {
        data: Omit<CheckoutSessionRow, 'id' | 'createdAt' | 'updatedAt'>;
      }) => {
        if (
          data.status === CheckoutSessionStatus.open &&
          Array.from(db.checkoutSessions.values()).some(
            (cs) => cs.cartId === data.cartId && cs.status === CheckoutSessionStatus.open,
          )
        ) {
          throw makeUniqueError('checkout_sessions_cart_open_uidx');
        }
        if (
          data.idempotencyKey &&
          Array.from(db.checkoutSessions.values()).some(
            (cs) => cs.storeId === data.storeId && cs.idempotencyKey === data.idempotencyKey,
          )
        ) {
          throw makeUniqueError('checkout_sessions_idempotency_uidx');
        }
        const now = new Date();
        const row: CheckoutSessionRow = {
          id: randomUUID(),
          ...data,
          createdAt: now,
          updatedAt: now,
        };
        db.checkoutSessions.set(row.id, row);
        return row;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<CheckoutSessionRow>;
      }) => {
        const existing = db.checkoutSessions.get(where.id)!;
        const updated = { ...existing, ...data, updatedAt: new Date() };
        db.checkoutSessions.set(existing.id, updated);
        return updated;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          id?: string | { in: string[] };
          storeId?: string;
          status?: CheckoutSessionStatus;
          expiresAt?: { lte?: Date; gt?: Date };
        };
        data: Partial<CheckoutSessionRow>;
      }) => {
        let count = 0;
        for (const [id, cs] of db.checkoutSessions.entries()) {
          if (typeof where.id === 'string' && cs.id !== where.id) continue;
          if (typeof where.id === 'object' && !where.id.in.includes(cs.id)) continue;
          if (where.storeId && cs.storeId !== where.storeId) continue;
          if (where.status && cs.status !== where.status) continue;
          if (where.expiresAt?.lte && cs.expiresAt > where.expiresAt.lte) continue;
          if (where.expiresAt?.gt && cs.expiresAt <= where.expiresAt.gt) continue;
          db.checkoutSessions.set(id, { ...cs, ...data, updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
    },
    stockReservationGroup: {
      findFirst: async ({
        where,
      }: {
        where: {
          storeId: string;
          checkoutSessionId?: string;
          idempotencyKey?: string;
          status?: StockReservationStatus;
        };
      }) => {
        const found = Array.from(db.reservationGroups.values()).find(
          (g) =>
            g.storeId === where.storeId &&
            (where.checkoutSessionId === undefined ||
              g.checkoutSessionId === where.checkoutSessionId) &&
            (where.idempotencyKey === undefined || g.idempotencyKey === where.idempotencyKey) &&
            (where.status === undefined || g.status === where.status),
        );
        return found ? hydrateGroup(found) : null;
      },
      findUnique: async ({
        where,
      }: {
        where: { storeId_idempotencyKey: { storeId: string; idempotencyKey: string } };
      }) => {
        const found = Array.from(db.reservationGroups.values()).find(
          (g) =>
            g.storeId === where.storeId_idempotencyKey.storeId &&
            g.idempotencyKey === where.storeId_idempotencyKey.idempotencyKey,
        );
        return found ? hydrateGroup(found) : null;
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const found = db.reservationGroups.get(where.id);
        if (!found) throw new Error('StockReservationGroup not found');
        return hydrateGroup(found);
      },
      findMany: async ({ where }: { where: { storeId: string; id?: { in: string[] } } }) =>
        Array.from(db.reservationGroups.values())
          .filter(
            (g) => g.storeId === where.storeId && (!where.id?.in || where.id.in.includes(g.id)),
          )
          .map((g) => hydrateGroup(g)),
      create: async ({
        data,
      }: {
        data: Omit<
          ReservationGroupRow,
          'id' | 'confirmedAt' | 'releasedAt' | 'createdAt' | 'updatedAt'
        >;
      }) => {
        const now = new Date();
        const row: ReservationGroupRow = {
          id: randomUUID(),
          ...data,
          confirmedAt: null,
          releasedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        db.reservationGroups.set(row.id, row);
        return row;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<ReservationGroupRow>;
      }) => {
        const existing = db.reservationGroups.get(where.id)!;
        const updated = { ...existing, ...data, updatedAt: new Date() };
        db.reservationGroups.set(existing.id, updated);
        return hydrateGroup(updated);
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id?: { in: string[] }; status?: StockReservationStatus };
        data: Partial<ReservationGroupRow>;
      }) => {
        let count = 0;
        for (const [id, g] of db.reservationGroups.entries()) {
          if (where.id?.in && !where.id.in.includes(id)) continue;
          if (where.status && g.status !== where.status) continue;
          db.reservationGroups.set(id, { ...g, ...data, updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
    },
    stockReservation: {
      create: async ({
        data,
      }: {
        data: Omit<ReservationRow, 'id' | 'confirmedAt' | 'releasedAt' | 'createdAt' | 'updatedAt'>;
      }) => {
        const now = new Date();
        const row: ReservationRow = {
          id: randomUUID(),
          ...data,
          confirmedAt: null,
          releasedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        db.reservations.set(row.id, row);
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { groupId?: string | { in: string[] }; status?: StockReservationStatus };
        data: Partial<ReservationRow>;
      }) => {
        let count = 0;
        for (const [id, r] of db.reservations.entries()) {
          if (typeof where.groupId === 'string' && r.groupId !== where.groupId) continue;
          if (typeof where.groupId === 'object' && !where.groupId.in.includes(r.groupId)) continue;
          if (where.status && r.status !== where.status) continue;
          db.reservations.set(id, { ...r, ...data, updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        db.auditLogs.push({ id: randomUUID(), ...data, createdAt: new Date() });
        return data;
      },
    },
    $executeRaw: async () => 1,
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join(' ');
      if (
        !sql.includes('FROM public.checkout_sessions') &&
        sql.includes('stock_reservation_groups') &&
        sql.includes('SKIP LOCKED')
      ) {
        const storeId = values[0] as string;
        const now = values[1] as Date;
        const hasGroupIdsFilter = sql.includes('id = ANY(');
        const groupIds = hasGroupIdsFilter ? (values[2] as string[]) : undefined;
        const limit = (hasGroupIdsFilter ? values[3] : values[2]) as number;
        return Array.from(db.reservationGroups.values())
          .filter(
            (g) =>
              g.storeId === storeId &&
              g.status === StockReservationStatus.active &&
              g.expiresAt.getTime() <= now.getTime() &&
              (!groupIds || groupIds.includes(g.id)),
          )
          .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
          .slice(0, limit)
          .map((g) => ({ id: g.id }));
      }
      if (sql.includes('public.checkout_sessions') && sql.includes('ANY(')) {
        const ids = values[0] as string[];
        return Array.from(db.checkoutSessions.values())
          .filter((cs) => ids.includes(cs.id))
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((cs) => ({ id: cs.id }));
      }
      if (sql.includes('public.checkout_sessions') && sql.includes('SKIP LOCKED')) {
        const hasStore = sql.includes('cs.store_id');
        const storeId = hasStore ? (values[0] as string) : undefined;
        const now = (hasStore ? values[1] : values[0]) as Date;
        const limit = (hasStore ? values[2] : values[1]) as number;
        return Array.from(db.checkoutSessions.values())
          .filter(
            (cs) =>
              (!storeId || cs.storeId === storeId) &&
              cs.status === CheckoutSessionStatus.open &&
              cs.expiresAt.getTime() <= now.getTime() &&
              !Array.from(db.reservationGroups.values()).some(
                (g) => g.checkoutSessionId === cs.id && g.status === StockReservationStatus.active,
              ),
          )
          .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
          .slice(0, limit)
          .map((cs) => ({ id: cs.id }));
      }
      return [];
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const prev = txLock;
      let releaseLock!: () => void;
      txLock = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });
      await prev;

      const snapshotCustomers = new Map(
        Array.from(db.customers.entries()).map(([k, v]) => [k, { ...v }]),
      );
      const snapshotInventory = new Map(
        Array.from(db.inventoryItems.entries()).map(([k, v]) => [k, { ...v }]),
      );
      const snapshotCarts = new Map(Array.from(db.carts.entries()).map(([k, v]) => [k, { ...v }]));
      const snapshotCartItems = new Map(
        Array.from(db.cartItems.entries()).map(([k, v]) => [k, { ...v }]),
      );
      const snapshotCheckouts = new Map(
        Array.from(db.checkoutSessions.entries()).map(([k, v]) => [k, { ...v }]),
      );
      const snapshotGroups = new Map(
        Array.from(db.reservationGroups.entries()).map(([k, v]) => [k, { ...v }]),
      );
      const snapshotReservations = new Map(
        Array.from(db.reservations.entries()).map(([k, v]) => [k, { ...v }]),
      );
      const snapshotAuditLogs = [...db.auditLogs];

      try {
        return await fn(client);
      } catch (err) {
        db.customers = snapshotCustomers;
        db.inventoryItems = snapshotInventory;
        db.carts = snapshotCarts;
        db.cartItems = snapshotCartItems;
        db.checkoutSessions = snapshotCheckouts;
        db.reservationGroups = snapshotGroups;
        db.reservations = snapshotReservations;
        db.auditLogs = snapshotAuditLogs;
        throw err;
      } finally {
        releaseLock();
      }
    },
  };

  return {
    client,
    getDb: () => db,
    reset,
  };
}

describe('Module 6: Cart & Checkout Management E2E', () => {
  let app: INestApplication;
  const prismaMock = createCartCheckoutPrisma();

  beforeAll(async () => {
    const supabaseStub = {
      verifyUserToken: async (token: string) => ({
        userId: token.replace('token-', ''),
        email: `${token}@example.com`,
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
        PrismaModule,
        AuditModule,
        SupabaseModule,
        InventoryModule,
        CartModule,
        CheckoutModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: PlatformAdminGuard },
        { provide: APP_GUARD, useClass: StoreMemberGuard },
        { provide: APP_GUARD, useClass: PermissionsGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock.client)
      .overrideProvider(SupabaseService)
      .useValue(supabaseStub)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    prismaMock.reset();
  });

  it('creates guest carts with server-generated 64-hex session tokens and rejects malformed tokens', async () => {
    const server = app.getHttpServer();

    const createdRes = await request(server).post('/api/v1/storefront/store-a/carts').expect(201);
    const token = createdRes.body.data.sessionToken as string;
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(createdRes.body.data.subtotal).toBe('0.00');

    const reusedRes = await request(server)
      .post('/api/v1/storefront/store-a/carts')
      .set('X-Cart-Session', token)
      .expect(201);
    expect(reusedRes.body.data.id).toBe(createdRes.body.data.id);

    const forgedRes = await request(server)
      .get('/api/v1/storefront/store-a/carts/current')
      .set('X-Cart-Session', 'forged-weak-token')
      .expect(400);
    expect(forgedRes.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
  });

  it('enforces tracked, untracked, and trackInventory=true missing inventory rules accurately', async () => {
    const server = app.getHttpServer();

    const cartRes = await request(server).post('/api/v1/storefront/store-a/carts').expect(201);
    const token = cartRes.body.data.sessionToken as string;

    // Missing inventory record when metadata.trackInventory === true -> 409 INVENTORY_NOT_INITIALIZED
    const uninitRes = await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('X-Cart-Session', token)
      .send({ variantId: VARIANT_UNINIT_TRACKED_ID, quantity: 1 })
      .expect(409);
    expect(uninitRes.body.error.code).toBe(ERROR_CODES.INVENTORY_NOT_INITIALIZED);

    // Insufficient tracked stock -> 409 INSUFFICIENT_STOCK
    const overStockRes = await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('X-Cart-Session', token)
      .send({ variantId: VARIANT_TRACKED_ID, quantity: 6 })
      .expect(409);
    expect(overStockRes.body.error.code).toBe(ERROR_CODES.INSUFFICIENT_STOCK);

    // Inactive variant and cross-store variant -> 404
    await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('X-Cart-Session', token)
      .send({ variantId: VARIANT_INACTIVE_ID, quantity: 1 })
      .expect(404);

    await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('X-Cart-Session', token)
      .send({ variantId: VARIANT_B_ID, quantity: 1 })
      .expect(404);

    // Add tracked + untracked (flag false) + digital (no inventory row) items
    await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('X-Cart-Session', token)
      .send({ variantId: VARIANT_TRACKED_ID, quantity: 2 })
      .expect(201);

    await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('X-Cart-Session', token)
      .send({ variantId: VARIANT_UNTRACKED_FLAG_ID, quantity: 1 })
      .expect(201);

    const addedDigital = await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('X-Cart-Session', token)
      .send({ variantId: VARIANT_DIGITAL_ID, quantity: 1 })
      .expect(201);

    // 19.99*2 + 5.00 + 10.00 = 54.98
    expect(addedDigital.body.data.subtotal).toBe('54.98');
    expect(addedDigital.body.data.canCheckout).toBe(true);
  });

  it('detects price drift, blocks checkout with 409 PRICE_CHANGED unless acknowledged, and preserves coupons usageCount', async () => {
    const server = app.getHttpServer();

    const cartRes = await request(server)
      .post('/api/v1/storefront/store-a/carts')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .expect(201);
    expect(cartRes.body.data.customerId).toBe(CUSTOMER_1_ID);

    await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .send({ variantId: VARIANT_TRACKED_ID, quantity: 2 })
      .expect(201);

    // Simulate catalog price update after adding to cart (19.99 -> 25.00)
    prismaMock.getDb().variants.get(VARIANT_TRACKED_ID)!.price = new Prisma.Decimal('25.00');

    const cartCheck = await request(server)
      .get('/api/v1/storefront/store-a/carts/current')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .expect(200);
    expect(cartCheck.body.data.hasPriceChanges).toBe(true);
    expect(cartCheck.body.data.items[0].unitPriceSnapshot).toBe('19.99');
    expect(cartCheck.body.data.items[0].currentUnitPrice).toBe('25.00');

    // Attempt checkout without acknowledgment -> 409 PRICE_CHANGED
    const priceBlocked = await request(server)
      .post('/api/v1/storefront/store-a/checkout/sessions')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .set('Idempotency-Key', 'chk-price-1')
      .send({ shippingAddressId: ADDRESS_CUST1_ID, couponCode: 'SAVE10' })
      .expect(409);
    expect(priceBlocked.body.error.code).toBe(ERROR_CODES.PRICE_CHANGED);
    expect(priceBlocked.body.error.details[0]).toMatchObject({
      field: `items.${VARIANT_TRACKED_ID}`,
      variantId: VARIANT_TRACKED_ID,
      previousPrice: '19.99',
      currentPrice: '25.00',
    });
    expect(prismaMock.getDb().inventoryItems.get(INV_TRACKED_ID)!.reserved).toBe(0);

    // Attempt with invalid/expired coupon -> 400 INVALID_COUPON
    const badCoupon = await request(server)
      .post('/api/v1/storefront/store-a/checkout/sessions')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .set('Idempotency-Key', 'chk-bad-coupon')
      .send({
        shippingAddressId: ADDRESS_CUST1_ID,
        couponCode: 'EXPIRED',
        acknowledgePriceChanges: true,
      })
      .expect(400);
    expect(badCoupon.body.error.code).toBe(ERROR_CODES.INVALID_COUPON);

    // Acknowledge price change + valid SAVE10 coupon (10% of 50.00 = 5.00 discount -> 45.00 grandTotal)
    const createdCheckout = await request(server)
      .post('/api/v1/storefront/store-a/checkout/sessions')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .set('Idempotency-Key', 'chk-price-ok')
      .send({
        shippingAddressId: ADDRESS_CUST1_ID,
        couponCode: 'SAVE10',
        acknowledgePriceChanges: true,
      })
      .expect(201);

    expect(createdCheckout.body.data.subtotal).toBe('50.00');
    expect(createdCheckout.body.data.discountTotal).toBe('5.00');
    expect(createdCheckout.body.data.taxTotal).toBe('0.00');
    expect(createdCheckout.body.data.shippingTotal).toBe('0.00');
    expect(createdCheckout.body.data.grandTotal).toBe('45.00');
    expect(createdCheckout.body.data.reservationGroup).toBeTruthy();
    expect(prismaMock.getDb().inventoryItems.get(INV_TRACKED_ID)!.reserved).toBe(2);
    expect(prismaMock.getDb().inventoryItems.get(INV_TRACKED_ID)!.available).toBe(3);

    // Module 6 must NOT increment coupon.usageCount
    expect(prismaMock.getDb().coupons.get(COUPON_SAVE10_ID)!.usageCount).toBe(2);

    // Replay with exact same Idempotency-Key returns same checkout id
    const replayed = await request(server)
      .post('/api/v1/storefront/store-a/checkout/sessions')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .set('Idempotency-Key', 'chk-price-ok')
      .send({
        shippingAddressId: ADDRESS_CUST1_ID,
        couponCode: 'SAVE10',
        acknowledgePriceChanges: true,
      })
      .expect(201);
    expect(replayed.body.data.id).toBe(createdCheckout.body.data.id);

    // Same Idempotency-Key with altered payload -> 409 IDEMPOTENCY_CONFLICT
    const conflictPayload = await request(server)
      .post('/api/v1/storefront/store-a/checkout/sessions')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .set('Idempotency-Key', 'chk-price-ok')
      .send({
        shippingAddressId: ADDRESS_CUST1_ID,
        acknowledgePriceChanges: true,
      })
      .expect(409);
    expect(conflictPayload.body.error.code).toBe(ERROR_CODES.IDEMPOTENCY_CONFLICT);

    // Cross-customer IDOR read -> 403
    await request(server)
      .get(`/api/v1/storefront/store-a/checkout/sessions/${createdCheckout.body.data.id}`)
      .set('Authorization', `Bearer token-${CUSTOMER_2_USER_ID}`)
      .expect(403);

    // Cancel checkout -> releases held stock cleanly
    const cancelled = await request(server)
      .post(`/api/v1/storefront/store-a/checkout/sessions/${createdCheckout.body.data.id}/cancel`)
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .expect(200);
    expect(cancelled.body.data.status).toBe(CheckoutSessionStatus.cancelled);
    expect(cancelled.body.data.reservationGroup.status).toBe(StockReservationStatus.released);
    expect(prismaMock.getDb().inventoryItems.get(INV_TRACKED_ID)!.reserved).toBe(0);
    expect(prismaMock.getDb().inventoryItems.get(INV_TRACKED_ID)!.available).toBe(5);
  });

  it('applies store checkout tax/shipping settings, expires overdue checkouts on read, and merges guest carts into auth carts', async () => {
    const server = app.getHttpServer();

    // Test Store B configured tax (18%) and shipping (50.00 flat below 1000.00)
    await request(server)
      .post('/api/v1/storefront/store-b/carts/current/items')
      .set('Authorization', `Bearer token-${CUSTOMER_2_USER_ID}`)
      .send({ variantId: VARIANT_B_ID, quantity: 1 })
      .expect(201);

    const storeBCheckout = await request(server)
      .post('/api/v1/storefront/store-b/checkout/sessions')
      .set('Authorization', `Bearer token-${CUSTOMER_2_USER_ID}`)
      .set('Idempotency-Key', 'store-b-1')
      .send({
        shippingAddress: {
          recipientName: 'Customer Two',
          line1: '99 Park St',
          city: 'Mumbai',
          state: 'MH',
          postalCode: '400001',
          countryCode: 'in',
        },
        ttlSeconds: 30,
      })
      .expect(201);

    // Variant B = 200.00, no inventory row (untracked), tax 18% = 36.00, shipping = 50.00, grandTotal = 286.00
    expect(storeBCheckout.body.data.taxTotal).toBe('36.00');
    expect(storeBCheckout.body.data.shippingTotal).toBe('50.00');
    expect(storeBCheckout.body.data.grandTotal).toBe('286.00');
    expect(storeBCheckout.body.data.reservationGroup).toBeNull();

    // Simulate checkout expiry & check lazy transition to expired on GET
    prismaMock.getDb().checkoutSessions.get(storeBCheckout.body.data.id)!.expiresAt = new Date(
      Date.now() - 5000,
    );
    const expiredRead = await request(server)
      .get(`/api/v1/storefront/store-b/checkout/sessions/${storeBCheckout.body.data.id}`)
      .set('Authorization', `Bearer token-${CUSTOMER_2_USER_ID}`)
      .expect(200);
    expect(expiredRead.body.data.status).toBe(CheckoutSessionStatus.expired);

    // Test guest cart -> authenticated customer merge in Store A
    await request(server).post('/api/v1/storefront/store-a/carts/merge').expect(401);

    await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .send({ variantId: VARIANT_TRACKED_ID, quantity: 1 })
      .expect(201);

    const guestCartRes = await request(server).post('/api/v1/storefront/store-a/carts').expect(201);
    const guestToken = guestCartRes.body.data.sessionToken as string;

    await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('X-Cart-Session', guestToken)
      .send({ variantId: VARIANT_TRACKED_ID, quantity: 2 })
      .expect(201);

    await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('X-Cart-Session', guestToken)
      .send({ variantId: VARIANT_DIGITAL_ID, quantity: 1 })
      .expect(201);

    const mergedRes = await request(server)
      .post('/api/v1/storefront/store-a/carts/merge')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .set('X-Cart-Session', guestToken)
      .expect(200);

    expect(mergedRes.body.data.mergedItemCount).toBe(2);
    expect(mergedRes.body.data.cart.totalQuantity).toBe(4);
    expect(mergedRes.body.data.cart.subtotal).toBe('69.97');

    // Guest token must now fail lookup (abandoned & cleared)
    await request(server)
      .get('/api/v1/storefront/store-a/carts/current')
      .set('X-Cart-Session', guestToken)
      .expect(404);

    expect(prismaMock.getDb().auditLogs.some((entry) => entry['action'] === 'cart.merged')).toBe(
      true,
    );
  });

  it('serializes concurrent cart additions, blocks out-of-stock merge inflation, normalizes blank fields, and enforces store currency + address IDOR', async () => {
    const server = app.getHttpServer();

    // Concurrent addItem accumulation on the same cart (2 + 2 = 4 out of onHand = 5)
    await Promise.all([
      request(server)
        .post('/api/v1/storefront/store-a/carts/current/items')
        .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
        .send({ variantId: VARIANT_TRACKED_ID, quantity: 2 })
        .expect(201),
      request(server)
        .post('/api/v1/storefront/store-a/carts/current/items')
        .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
        .send({ variantId: VARIANT_TRACKED_ID, quantity: 2 })
        .expect(201),
    ]);

    const afterConcurrentAdd = await request(server)
      .get('/api/v1/storefront/store-a/carts/current')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .expect(200);
    expect(afterConcurrentAdd.body.data.items[0].quantity).toBe(4);

    // Mismatched product currency rejected cleanly
    prismaMock.getDb().products.get(PRODUCT_DIGITAL_ID)!.currency = 'USD';
    await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .send({ variantId: VARIANT_DIGITAL_ID, quantity: 1 })
      .expect(409);
    prismaMock.getDb().products.get(PRODUCT_DIGITAL_ID)!.currency = 'INR';

    // Cross-customer saved shippingAddressId IDOR blocked (CUSTOMER_2 trying CUSTOMER_1's address -> 404)
    await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('Authorization', `Bearer token-${CUSTOMER_2_USER_ID}`)
      .send({ variantId: VARIANT_DIGITAL_ID, quantity: 1 })
      .expect(201);

    await request(server)
      .post('/api/v1/storefront/store-a/checkout/sessions')
      .set('Authorization', `Bearer token-${CUSTOMER_2_USER_ID}`)
      .set('Idempotency-Key', 'idor-addr-attempt')
      .send({ shippingAddressId: ADDRESS_CUST1_ID })
      .expect(404);

    // Blank optional notes/phone/line2 normalize cleanly to null instead of empty strings
    const cleanCheckout = await request(server)
      .post('/api/v1/storefront/store-a/checkout/sessions')
      .set('Authorization', `Bearer token-${CUSTOMER_2_USER_ID}`)
      .set('Idempotency-Key', 'blank-norm-1')
      .send({
        shippingAddress: {
          recipientName: 'Customer Two',
          phone: '   ',
          line1: '55 Oak Rd',
          line2: '  ',
          city: 'Delhi',
          state: 'DL',
          postalCode: '110001',
          countryCode: 'IN',
        },
        notes: '   ',
      })
      .expect(201);
    expect(cleanCheckout.body.data.notes).toBeNull();
    expect(cleanCheckout.body.data.shippingAddress.phone).toBeNull();
    expect(cleanCheckout.body.data.shippingAddress.line2).toBeNull();

    // Guest cart merge when tracked item hits 0 stock must NOT inflate existing quantity
    const guestRes = await request(server).post('/api/v1/storefront/store-a/carts').expect(201);
    const guestToken = guestRes.body.data.sessionToken as string;
    await request(server)
      .post('/api/v1/storefront/store-a/carts/current/items')
      .set('X-Cart-Session', guestToken)
      .send({ variantId: VARIANT_TRACKED_ID, quantity: 1 })
      .expect(201);

    // Drop available stock to 0 before merge
    prismaMock.getDb().inventoryItems.get(INV_TRACKED_ID)!.onHand = 0;
    prismaMock.getDb().inventoryItems.get(INV_TRACKED_ID)!.available = 0;

    const mergedZeroStock = await request(server)
      .post('/api/v1/storefront/store-a/carts/merge')
      .set('Authorization', `Bearer token-${CUSTOMER_1_USER_ID}`)
      .set('X-Cart-Session', guestToken)
      .expect(200);
    expect(mergedZeroStock.body.data.mergedItemCount).toBe(0);
    expect(mergedZeroStock.body.data.skippedInactiveCount).toBe(1);
    expect(mergedZeroStock.body.data.cart.items[0].quantity).toBe(4);
  });
});
