import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  InventoryMovementReason,
  MemberStatus,
  PlatformRole,
  Prisma,
  ProductStatus,
  StockReservationStatus,
  StoreRole,
  StoreStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.setup';
import { STORE_PERMISSIONS } from '../src/common/constants/permissions';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { PlatformAdminGuard } from '../src/common/guards/platform-admin.guard';
import { StoreMemberGuard } from '../src/common/guards/store-member.guard';
import { validateEnv } from '../src/config/env.validation';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { AuditModule } from '../src/modules/audit/audit.module';
import { InventoryModule } from '../src/modules/inventory/inventory.module';
import { ProductsModule } from '../src/modules/products/products.module';
import { SupabaseModule } from '../src/modules/supabase/supabase.module';
import { SupabaseService } from '../src/modules/supabase/supabase.service';

const OWNER_ID = '31000000-0000-4000-8000-000000000001';
const STAFF_ID = '31000000-0000-4000-8000-000000000002';
const READ_ONLY_STAFF_ID = '31000000-0000-4000-8000-000000000003';
const NO_INV_STAFF_ID = '31000000-0000-4000-8000-000000000004';
const STORE_B_OWNER_ID = '31000000-0000-4000-8000-000000000005';

const STORE_A_ID = '41000000-0000-4000-8000-000000000001';
const STORE_B_ID = '41000000-0000-4000-8000-000000000002';
const SUSPENDED_STORE_ID = '41000000-0000-4000-8000-000000000003';

const PRODUCT_A_ID = '51000000-0000-4000-8000-000000000001';
const PRODUCT_B_ID = '51000000-0000-4000-8000-000000000002';
const VARIANT_A1_ID = '61000000-0000-4000-8000-000000000001';
const VARIANT_A2_ID = '61000000-0000-4000-8000-000000000002';
const VARIANT_B1_ID = '61000000-0000-4000-8000-000000000003';
const CHECKOUT_A1_ID = '71000000-0000-4000-8000-000000000001';

interface ProductRow {
  id: string;
  storeId: string;
  title: string;
  slug: string;
  status: ProductStatus;
  basePrice: Prisma.Decimal;
  compareAtPrice: Prisma.Decimal | null;
  currency: string;
  skuPrefix: string | null;
  metadata: Record<string, unknown>;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface VariantRow {
  id: string;
  storeId: string;
  productId: string;
  title: string;
  sku: string;
  barcode: string | null;
  price: Prisma.Decimal;
  compareAtPrice: Prisma.Decimal | null;
  options: Record<string, unknown>;
  isDefault: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface InventoryItemRow {
  id: string;
  storeId: string;
  variantId: string;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  trackInventory: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface InventoryMovementRow {
  id: string;
  storeId: string;
  inventoryItemId: string;
  delta: number;
  reason: InventoryMovementReason;
  referenceType: string | null;
  referenceId: string | null;
  note: string | null;
  actorId: string | null;
  createdAt: Date;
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

function makeUniqueError(target: string): Error & { code: string; meta: { target: string[] } } {
  const err = new Error('Unique constraint violation') as Error & {
    code: string;
    meta: { target: string[] };
  };
  err.code = 'P2002';
  err.meta = { target: [target] };
  return err;
}

function applyInventoryTriggerAndChecks(row: InventoryItemRow): InventoryItemRow {
  // Mirrors DB trigger `private.sync_inventory_available()` + CHECK constraints in 0004 & 0012.
  const syncedAvailable = row.onHand - row.reserved;
  if (row.onHand < 0 || row.reserved < 0 || row.reserved > row.onHand || syncedAvailable < 0) {
    throw new Error('CHECK constraint violation on inventory_items');
  }
  return {
    ...row,
    available: syncedAvailable,
  };
}

function createInventoryPrisma() {
  const users = new Map([
    [
      OWNER_ID,
      {
        id: OWNER_ID,
        email: 'owner@storeside.dev',
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ],
    [
      STAFF_ID,
      {
        id: STAFF_ID,
        email: 'staff@storeside.dev',
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ],
    [
      READ_ONLY_STAFF_ID,
      {
        id: READ_ONLY_STAFF_ID,
        email: 'readonly@storeside.dev',
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ],
    [
      NO_INV_STAFF_ID,
      {
        id: NO_INV_STAFF_ID,
        email: 'noinv@storeside.dev',
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ],
    [
      STORE_B_OWNER_ID,
      {
        id: STORE_B_OWNER_ID,
        email: 'ownerb@storeside.dev',
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ],
  ]);

  const stores = new Map([
    [
      STORE_A_ID,
      {
        id: STORE_A_ID,
        ownerId: OWNER_ID,
        name: 'Store A',
        slug: 'store-a',
        status: StoreStatus.active,
        defaultCurrency: 'INR',
      },
    ],
    [
      STORE_B_ID,
      {
        id: STORE_B_ID,
        ownerId: STORE_B_OWNER_ID,
        name: 'Store B',
        slug: 'store-b',
        status: StoreStatus.active,
        defaultCurrency: 'INR',
      },
    ],
    [
      SUSPENDED_STORE_ID,
      {
        id: SUSPENDED_STORE_ID,
        ownerId: OWNER_ID,
        name: 'Suspended Store',
        slug: 'suspended-store',
        status: StoreStatus.suspended,
        defaultCurrency: 'INR',
      },
    ],
  ]);

  const memberships = [
    {
      storeId: STORE_A_ID,
      userId: OWNER_ID,
      role: StoreRole.owner,
      permissions: [] as string[],
      status: MemberStatus.active,
    },
    {
      storeId: STORE_A_ID,
      userId: STAFF_ID,
      role: StoreRole.staff,
      permissions: [] as string[],
      status: MemberStatus.active,
    },
    {
      storeId: STORE_A_ID,
      userId: READ_ONLY_STAFF_ID,
      role: StoreRole.staff,
      permissions: [] as string[],
      status: MemberStatus.active,
      overrideEffectivePermissions: [STORE_PERMISSIONS.INVENTORY_READ],
    },
    {
      storeId: STORE_A_ID,
      userId: NO_INV_STAFF_ID,
      role: StoreRole.staff,
      permissions: [] as string[],
      status: MemberStatus.active,
      overrideEffectivePermissions: [STORE_PERMISSIONS.CATALOG_READ],
    },
    {
      storeId: STORE_B_ID,
      userId: STORE_B_OWNER_ID,
      role: StoreRole.owner,
      permissions: [] as string[],
      status: MemberStatus.active,
    },
    {
      storeId: SUSPENDED_STORE_ID,
      userId: OWNER_ID,
      role: StoreRole.owner,
      permissions: [] as string[],
      status: MemberStatus.active,
    },
  ];

  const db = {
    products: new Map<string, ProductRow>(),
    variants: new Map<string, VariantRow>(),
    inventoryItems: new Map<string, InventoryItemRow>(),
    inventoryMovements: [] as InventoryMovementRow[],
    checkoutSessions: new Map<string, { id: string; storeId: string }>(),
    reservationGroups: new Map<string, ReservationGroupRow>(),
    reservations: new Map<string, ReservationRow>(),
    auditLogs: [] as Array<Record<string, unknown>>,
  };

  let txLock: Promise<void> = Promise.resolve();

  const reset = () => {
    db.products.clear();
    db.variants.clear();
    db.inventoryItems.clear();
    db.inventoryMovements = [];
    db.checkoutSessions.clear();
    db.reservationGroups.clear();
    db.reservations.clear();
    db.auditLogs = [];

    const now = new Date();
    db.products.set(PRODUCT_A_ID, {
      id: PRODUCT_A_ID,
      storeId: STORE_A_ID,
      title: 'Ceramic Mug',
      slug: 'ceramic-mug',
      status: ProductStatus.active,
      basePrice: new Prisma.Decimal('499.00'),
      compareAtPrice: null,
      currency: 'INR',
      skuPrefix: 'MUG',
      metadata: {},
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    db.products.set(PRODUCT_B_ID, {
      id: PRODUCT_B_ID,
      storeId: STORE_B_ID,
      title: 'Store B Tee',
      slug: 'store-b-tee',
      status: ProductStatus.active,
      basePrice: new Prisma.Decimal('799.00'),
      compareAtPrice: null,
      currency: 'INR',
      skuPrefix: 'TEE',
      metadata: {},
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    db.variants.set(VARIANT_A1_ID, {
      id: VARIANT_A1_ID,
      storeId: STORE_A_ID,
      productId: PRODUCT_A_ID,
      title: 'Matte Black',
      sku: 'MUG-BLK-01',
      barcode: null,
      price: new Prisma.Decimal('499.00'),
      compareAtPrice: null,
      options: { color: 'Black' },
      isDefault: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    db.variants.set(VARIANT_A2_ID, {
      id: VARIANT_A2_ID,
      storeId: STORE_A_ID,
      productId: PRODUCT_A_ID,
      title: 'Chalk White',
      sku: 'MUG-WHT-02',
      barcode: null,
      price: new Prisma.Decimal('499.00'),
      compareAtPrice: null,
      options: { color: 'White' },
      isDefault: false,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    db.variants.set(VARIANT_B1_ID, {
      id: VARIANT_B1_ID,
      storeId: STORE_B_ID,
      productId: PRODUCT_B_ID,
      title: 'Navy',
      sku: 'TEE-NVY-01',
      barcode: null,
      price: new Prisma.Decimal('799.00'),
      compareAtPrice: null,
      options: { color: 'Navy' },
      isDefault: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    db.checkoutSessions.set(CHECKOUT_A1_ID, { id: CHECKOUT_A1_ID, storeId: STORE_A_ID });
  };

  reset();

  const hydrateInventoryItem = (row: InventoryItemRow) => {
    const variant = db.variants.get(row.variantId);
    const product = variant ? db.products.get(variant.productId) : undefined;
    return {
      ...row,
      ...(variant && product
        ? {
            variant: {
              id: variant.id,
              productId: variant.productId,
              title: variant.title,
              sku: variant.sku,
              barcode: variant.barcode,
              isActive: variant.isActive,
              product: {
                title: product.title,
                slug: product.slug,
                status: product.status,
              },
            },
          }
        : {}),
    };
  };

  const hydrateGroup = (group: ReservationGroupRow) => {
    const lines = Array.from(db.reservations.values())
      .filter((r) => r.groupId === group.id)
      .sort((a, b) => a.inventoryItemId.localeCompare(b.inventoryItemId))
      .map((line) => {
        const inv = db.inventoryItems.get(line.inventoryItemId);
        const variant = inv ? db.variants.get(inv.variantId) : undefined;
        return {
          ...line,
          ...(variant
            ? {
                inventoryItem: {
                  variant: {
                    id: variant.id,
                    title: variant.title,
                    sku: variant.sku,
                  },
                },
              }
            : {}),
        };
      });

    return {
      ...group,
      items: lines,
    };
  };

  const matchesInventoryWhere = (
    row: InventoryItemRow,
    where: Record<string, unknown>,
  ): boolean => {
    if (Array.isArray(where['AND'])) {
      return (where['AND'] as Array<Record<string, unknown>>).every((sub) =>
        matchesInventoryWhere(row, sub),
      );
    }
    if (where['storeId'] && row.storeId !== where['storeId']) return false;
    if (where['id']) {
      if (typeof where['id'] === 'string' && row.id !== where['id']) return false;
      if (
        typeof where['id'] === 'object' &&
        where['id'] !== null &&
        Array.isArray((where['id'] as { in?: string[] }).in) &&
        !(where['id'] as { in: string[] }).in.includes(row.id)
      ) {
        return false;
      }
    }
    if (where['variantId']) {
      if (typeof where['variantId'] === 'string' && row.variantId !== where['variantId']) {
        return false;
      }
      if (
        typeof where['variantId'] === 'object' &&
        where['variantId'] !== null &&
        Array.isArray((where['variantId'] as { in?: string[] }).in) &&
        !(where['variantId'] as { in: string[] }).in.includes(row.variantId)
      ) {
        return false;
      }
    }
    if (where['trackInventory'] !== undefined && row.trackInventory !== where['trackInventory']) {
      return false;
    }
    if (where['available'] && typeof where['available'] === 'object') {
      const avFilter = where['available'] as { lte?: unknown };
      if (typeof avFilter.lte === 'number' && row.available > avFilter.lte) {
        return false;
      }
      if (
        typeof avFilter.lte === 'object' &&
        avFilter.lte !== null &&
        (avFilter.lte as { _field?: string })._field === 'lowStockThreshold' &&
        row.available > row.lowStockThreshold
      ) {
        return false;
      }
    }
    if (Array.isArray(where['OR'])) {
      const anyMatch = (where['OR'] as Array<Record<string, unknown>>).some((sub) =>
        matchesInventoryWhere(row, sub),
      );
      if (!anyMatch) return false;
    }
    if (where['variant'] && typeof where['variant'] === 'object') {
      const variantFilter = where['variant'] as Record<string, unknown>;
      const variant = db.variants.get(row.variantId);
      const product = variant ? db.products.get(variant.productId) : undefined;
      if (!variant || !product) return false;
      if (variantFilter['productId'] && variant.productId !== variantFilter['productId']) {
        return false;
      }
      if (Array.isArray(variantFilter['OR'])) {
        const searchMatch = (variantFilter['OR'] as Array<Record<string, unknown>>).some(
          (clause) => {
            const skuTerm = (clause['sku'] as { contains?: string } | undefined)?.contains;
            const titleTerm = (clause['title'] as { contains?: string } | undefined)?.contains;
            const productTerm = (clause['product'] as { title?: { contains?: string } } | undefined)
              ?.title?.contains;
            return Boolean(
              (skuTerm && variant.sku.toLowerCase().includes(skuTerm.toLowerCase())) ||
              (titleTerm && variant.title.toLowerCase().includes(titleTerm.toLowerCase())) ||
              (productTerm && product.title.toLowerCase().includes(productTerm.toLowerCase())),
            );
          },
        );
        if (!searchMatch) return false;
      }
    }
    return true;
  };

  const client = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
    },
    store: {
      findUnique: async ({ where }: { where: { id: string } }) => stores.get(where.id) ?? null,
    },
    storeMember: {
      findUnique: async ({
        where,
      }: {
        where: { storeId_userId: { storeId: string; userId: string } };
      }) => {
        const m = memberships.find(
          (row) =>
            row.storeId === where.storeId_userId.storeId &&
            row.userId === where.storeId_userId.userId,
        );
        if (!m) return null;
        return {
          ...m,
          store: stores.get(m.storeId),
        };
      },
    },
    subscription: {
      findFirst: async () => ({
        status: SubscriptionStatus.active,
        plan: { limits: { maxProducts: 50 } },
      }),
    },
    product: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        return (
          Array.from(db.products.values()).find((p) => {
            if (where['id'] && p.id !== where['id']) return false;
            if (where['storeId'] && p.storeId !== where['storeId']) return false;
            if (where['deletedAt'] === null && p.deletedAt !== null) return false;
            return true;
          }) ?? null
        );
      },
    },
    productVariant: {
      findUnique: async ({
        where,
      }: {
        where: { storeId_sku?: { storeId: string; sku: string }; id?: string };
      }) => {
        if (where.storeId_sku) {
          return (
            Array.from(db.variants.values()).find(
              (v) => v.storeId === where.storeId_sku!.storeId && v.sku === where.storeId_sku!.sku,
            ) ?? null
          );
        }
        return where.id ? (db.variants.get(where.id) ?? null) : null;
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        return (
          Array.from(db.variants.values()).find((v) => {
            if (where['id'] && v.id !== where['id']) return false;
            if (where['storeId'] && v.storeId !== where['storeId']) return false;
            if (where['product'] && typeof where['product'] === 'object') {
              const prod = db.products.get(v.productId);
              if (!prod) return false;
              if (
                (where['product'] as Record<string, unknown>)['deletedAt'] === null &&
                prod.deletedAt !== null
              ) {
                return false;
              }
            }
            return true;
          }) ?? null
        );
      },
      count: async ({ where }: { where: Record<string, unknown> }) =>
        Array.from(db.variants.values()).filter((v) => {
          if (where['storeId'] && v.storeId !== where['storeId']) return false;
          if (where['productId'] && v.productId !== where['productId']) return false;
          if (where['isDefault'] !== undefined && v.isDefault !== where['isDefault']) return false;
          if (where['isActive'] !== undefined && v.isActive !== where['isActive']) return false;
          return true;
        }).length,
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }: { data: Omit<VariantRow, 'id' | 'createdAt' | 'updatedAt'> }) => {
        const now = new Date();
        const row: VariantRow = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
        db.variants.set(row.id, row);
        return row;
      },
    },
    checkoutSession: {
      findFirst: async ({ where }: { where: { id: string; storeId: string } }) => {
        const session = db.checkoutSessions.get(where.id);
        return session && session.storeId === where.storeId ? session : null;
      },
    },
    inventoryItem: {
      fields: {
        lowStockThreshold: { _field: 'lowStockThreshold' },
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const match = Array.from(db.inventoryItems.values()).find((row) =>
          matchesInventoryWhere(row, where),
        );
        return match ? hydrateInventoryItem(match) : null;
      },
      findMany: async ({
        where = {},
        orderBy,
        skip = 0,
        take,
      }: {
        where?: Record<string, unknown>;
        orderBy?: Array<Record<string, 'asc' | 'desc'>>;
        skip?: number;
        take?: number;
      }) => {
        let rows = Array.from(db.inventoryItems.values()).filter((row) =>
          matchesInventoryWhere(row, where),
        );
        if (orderBy && orderBy.length > 0) {
          const primary = orderBy[0] ?? {};
          const [field, dir] = Object.entries(primary)[0] ?? ['createdAt', 'desc'];
          rows = rows.sort((a, b) => {
            const av = a[field as keyof InventoryItemRow];
            const bv = b[field as keyof InventoryItemRow];
            let cmp = 0;
            if (av instanceof Date && bv instanceof Date) {
              cmp = av.getTime() - bv.getTime();
            } else if (typeof av === 'number' && typeof bv === 'number') {
              cmp = av - bv;
            } else {
              cmp = String(av).localeCompare(String(bv));
            }
            return dir === 'asc' ? cmp : -cmp;
          });
        }
        const sliced = take !== undefined ? rows.slice(skip, skip + take) : rows.slice(skip);
        return sliced.map(hydrateInventoryItem);
      },
      count: async ({ where = {} }: { where?: Record<string, unknown> }) =>
        Array.from(db.inventoryItems.values()).filter((row) => matchesInventoryWhere(row, where))
          .length,
      create: async ({
        data,
      }: {
        data: {
          storeId: string;
          variantId: string;
          onHand: number;
          reserved: number;
          trackInventory: boolean;
          lowStockThreshold: number;
        };
      }) => {
        const dup = Array.from(db.inventoryItems.values()).find(
          (r) => r.variantId === data.variantId,
        );
        if (dup) throw makeUniqueError('variant_id');
        const now = new Date();
        const row = applyInventoryTriggerAndChecks({
          id: randomUUID(),
          storeId: data.storeId,
          variantId: data.variantId,
          onHand: data.onHand,
          reserved: data.reserved,
          available: 0, // overwritten by trigger simulator
          lowStockThreshold: data.lowStockThreshold,
          trackInventory: data.trackInventory,
          createdAt: now,
          updatedAt: now,
        });
        db.inventoryItems.set(row.id, row);
        return hydrateInventoryItem(row);
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: {
          onHand?: number | { increment?: number; decrement?: number };
          reserved?: number | { increment?: number; decrement?: number };
          trackInventory?: boolean;
          lowStockThreshold?: number;
        };
      }) => {
        const existing = db.inventoryItems.get(where.id);
        if (!existing) throw new Error('InventoryItem not found');

        const resolveDeltaField = (
          currentVal: number,
          input: number | { increment?: number; decrement?: number } | undefined,
        ): number => {
          if (input === undefined) return currentVal;
          if (typeof input === 'number') return input;
          if (input.increment !== undefined) return currentVal + input.increment;
          if (input.decrement !== undefined) return currentVal - input.decrement;
          return currentVal;
        };

        const updated = applyInventoryTriggerAndChecks({
          ...existing,
          onHand: resolveDeltaField(existing.onHand, data.onHand),
          reserved: resolveDeltaField(existing.reserved, data.reserved),
          trackInventory:
            data.trackInventory !== undefined ? data.trackInventory : existing.trackInventory,
          lowStockThreshold:
            data.lowStockThreshold !== undefined
              ? data.lowStockThreshold
              : existing.lowStockThreshold,
          updatedAt: new Date(),
        });
        db.inventoryItems.set(existing.id, updated);
        return hydrateInventoryItem(updated);
      },
    },
    inventoryMovement: {
      create: async ({ data }: { data: Omit<InventoryMovementRow, 'id' | 'createdAt'> }) => {
        if (data.delta === 0) {
          throw new Error('CHECK constraint violation: inventory_movements.delta <> 0');
        }
        const row: InventoryMovementRow = {
          id: randomUUID(),
          ...data,
          createdAt: new Date(),
        };
        db.inventoryMovements.push(row);
        return row;
      },
      count: async ({ where }: { where: Record<string, unknown> }) => {
        return db.inventoryMovements.filter((m) => {
          if (where['storeId'] && m.storeId !== where['storeId']) return false;
          if (where['inventoryItemId'] && m.inventoryItemId !== where['inventoryItemId']) {
            return false;
          }
          if (where['reason'] && m.reason !== where['reason']) return false;
          if (where['referenceType'] && m.referenceType !== where['referenceType']) return false;
          if (where['referenceId'] && m.referenceId !== where['referenceId']) return false;
          return true;
        }).length;
      },
      findMany: async ({
        where,
        skip = 0,
        take = 20,
      }: {
        where: Record<string, unknown>;
        skip?: number;
        take?: number;
      }) => {
        return db.inventoryMovements
          .filter((m) => {
            if (where['storeId'] && m.storeId !== where['storeId']) return false;
            if (where['inventoryItemId'] && m.inventoryItemId !== where['inventoryItemId']) {
              return false;
            }
            if (where['reason'] && m.reason !== where['reason']) return false;
            if (where['referenceType'] && m.referenceType !== where['referenceType']) return false;
            if (where['referenceId'] && m.referenceId !== where['referenceId']) return false;
            return true;
          })
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(skip, skip + take);
      },
    },
    stockReservationGroup: {
      findUnique: async ({
        where,
      }: {
        where: { storeId_idempotencyKey: { storeId: string; idempotencyKey: string } };
      }) => {
        const group = Array.from(db.reservationGroups.values()).find(
          (g) =>
            g.storeId === where.storeId_idempotencyKey.storeId &&
            g.idempotencyKey === where.storeId_idempotencyKey.idempotencyKey,
        );
        return group ? hydrateGroup(group) : null;
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const group = Array.from(db.reservationGroups.values()).find((g) => {
          if (where['id'] && g.id !== where['id']) return false;
          if (where['storeId'] && g.storeId !== where['storeId']) return false;
          if (where['checkoutSessionId'] && g.checkoutSessionId !== where['checkoutSessionId']) {
            return false;
          }
          if (where['status'] && g.status !== where['status']) return false;
          return true;
        });
        return group ? hydrateGroup(group) : null;
      },
      count: async ({ where }: { where: Record<string, unknown> }) =>
        Array.from(db.reservationGroups.values()).filter((g) => {
          if (where['storeId'] && g.storeId !== where['storeId']) return false;
          if (where['status'] && g.status !== where['status']) return false;
          if (where['checkoutSessionId'] && g.checkoutSessionId !== where['checkoutSessionId']) {
            return false;
          }
          return true;
        }).length,
      findMany: async ({
        where,
        skip = 0,
        take = 20,
      }: {
        where: Record<string, unknown>;
        skip?: number;
        take?: number;
      }) => {
        const list = Array.from(db.reservationGroups.values())
          .filter((g) => {
            if (where['storeId'] && g.storeId !== where['storeId']) return false;
            if (where['status'] && g.status !== where['status']) return false;
            if (where['checkoutSessionId'] && g.checkoutSessionId !== where['checkoutSessionId']) {
              return false;
            }
            if (
              where['id'] &&
              typeof where['id'] === 'object' &&
              Array.isArray((where['id'] as { in?: string[] }).in) &&
              !(where['id'] as { in: string[] }).in.includes(g.id)
            ) {
              return false;
            }
            if (where['expiresAt'] && typeof where['expiresAt'] === 'object') {
              const lte = (where['expiresAt'] as { lte?: Date }).lte;
              if (lte && g.expiresAt.getTime() > lte.getTime()) return false;
            }
            return true;
          })
          .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
          .slice(skip, skip + take);
        return list.map(hydrateGroup);
      },
      create: async ({
        data,
      }: {
        data: Omit<
          ReservationGroupRow,
          'id' | 'confirmedAt' | 'releasedAt' | 'createdAt' | 'updatedAt'
        >;
      }) => {
        const dupIdem = Array.from(db.reservationGroups.values()).find(
          (g) => g.storeId === data.storeId && g.idempotencyKey === data.idempotencyKey,
        );
        if (dupIdem) throw makeUniqueError('stock_reservation_groups_store_idem_unique');

        if (data.checkoutSessionId && data.status === StockReservationStatus.active) {
          const dupCheckout = Array.from(db.reservationGroups.values()).find(
            (g) =>
              g.checkoutSessionId === data.checkoutSessionId &&
              g.status === StockReservationStatus.active,
          );
          if (dupCheckout) throw makeUniqueError('stock_reservation_groups_checkout_active_uidx');
        }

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
        const existing = db.reservationGroups.get(where.id);
        if (!existing) throw new Error('ReservationGroup not found');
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
        if (data.quantity <= 0) {
          throw new Error('CHECK constraint violation: stock_reservations.quantity > 0');
        }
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
          if (
            typeof where.groupId === 'object' &&
            Array.isArray(where.groupId.in) &&
            !where.groupId.in.includes(r.groupId)
          ) {
            continue;
          }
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
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join(' ');
      if (sql.includes('stock_reservation_groups') && sql.includes('SKIP LOCKED')) {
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
      return [];
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      // Serialize transactions and snapshot state so concurrent `Promise.all` tests exercise real rollback + isolation.
      const prev = txLock;
      let releaseLock!: () => void;
      txLock = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });
      await prev;

      const snapshotInventory = new Map(
        Array.from(db.inventoryItems.entries()).map(([k, v]) => [k, { ...v }]),
      );
      const snapshotMovements = db.inventoryMovements.map((m) => ({ ...m }));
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
        db.inventoryItems = snapshotInventory;
        db.inventoryMovements = snapshotMovements;
        db.reservationGroups = snapshotGroups;
        db.reservations = snapshotReservations;
        db.auditLogs = snapshotAuditLogs;
        throw err;
      } finally {
        releaseLock();
      }
    },
  };

  return { client, db, reset };
}

describe('Module 5: Inventory Management & Stock Reservations E2E', () => {
  let app: INestApplication;
  const prismaMock = createInventoryPrisma();

  beforeAll(async () => {
    const supabaseStub = {
      verifyUserToken: async (token: string) => ({
        userId: token.replace('token-', ''),
        email: `${token}@storeside.dev`,
      }),
    };

    const customPermissionsGuard = {
      canActivate: (context: {
        switchToHttp: () => { getRequest: () => Record<string, unknown> };
      }) => {
        const req = context.switchToHttp().getRequest();
        const user = req['user'] as { id?: string } | undefined;
        const membership = req['storeMembership'] as { permissions: string[] } | undefined;
        if (membership && user?.id) {
          if (user.id === READ_ONLY_STAFF_ID) {
            membership.permissions = [STORE_PERMISSIONS.INVENTORY_READ];
          } else if (user.id === NO_INV_STAFF_ID) {
            membership.permissions = [STORE_PERMISSIONS.CATALOG_READ];
          }
        }
        return true;
      },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validate: () => validateEnv({ NODE_ENV: 'test' }),
        }),
        PrismaModule,
        AuditModule,
        SupabaseModule,
        ProductsModule,
        InventoryModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: PlatformAdminGuard },
        { provide: APP_GUARD, useClass: StoreMemberGuard },
        { provide: APP_GUARD, useValue: customPermissionsGuard },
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

  beforeEach(() => {
    prismaMock.reset();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('initializes variant inventory explicitly, blocks duplicates, does not auto-create on variant POST, and isolates stores', async () => {
    // Module 4 variant creation must NOT auto-create inventory records
    const newVarRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${PRODUCT_A_ID}/variants`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ title: 'Forest Green', sku: 'MUG-GRN-03', price: '549.00' })
      .expect(201);
    const createdVariantId = newVarRes.body.data.id as string;
    expect(prismaMock.db.inventoryItems.size).toBe(0);

    // Explicitly initialize with opening stock
    const initRes = await request(app.getHttpServer())
      .put(`/api/v1/stores/${STORE_A_ID}/variants/${VARIANT_A1_ID}/inventory`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({ onHand: 20, trackInventory: true, lowStockThreshold: 5, note: 'Opening stock' })
      .expect(200);

    expect(initRes.body.data).toMatchObject({
      storeId: STORE_A_ID,
      variantId: VARIANT_A1_ID,
      onHand: 20,
      reserved: 0,
      available: 20,
      lowStockThreshold: 5,
      trackInventory: true,
      isLowStock: false,
    });
    expect(prismaMock.db.inventoryMovements).toHaveLength(1);
    expect(prismaMock.db.inventoryMovements[0]).toMatchObject({
      delta: 20,
      reason: InventoryMovementReason.initial,
    });

    // Zero-stock initialization records no zero-delta movement
    const zeroInitRes = await request(app.getHttpServer())
      .put(`/api/v1/stores/${STORE_A_ID}/variants/${createdVariantId}/inventory`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ onHand: 0, trackInventory: true, lowStockThreshold: 3 })
      .expect(200);
    expect(zeroInitRes.body.data.available).toBe(0);
    expect(zeroInitRes.body.data.isLowStock).toBe(true);
    expect(prismaMock.db.inventoryMovements).toHaveLength(1);

    // Duplicate initialization is rejected with 409
    const dupRes = await request(app.getHttpServer())
      .put(`/api/v1/stores/${STORE_A_ID}/variants/${VARIANT_A1_ID}/inventory`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ onHand: 10 })
      .expect(409);
    expect(dupRes.body.error.code).toBe('INVENTORY_ALREADY_INITIALIZED');

    // Cross-store access blocked: Store B owner cannot touch Store A, Store A cannot init Store B variant
    await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_A_ID}/inventory`)
      .set('Authorization', `Bearer token-${STORE_B_OWNER_ID}`)
      .expect(403);

    await request(app.getHttpServer())
      .put(`/api/v1/stores/${STORE_A_ID}/variants/${VARIANT_B1_ID}/inventory`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ onHand: 10 })
      .expect(404);
  });

  it('supports restock, adjustments, settings, low-stock filters, insufficient stock guards, and ledger reconciliation', async () => {
    const init = await request(app.getHttpServer())
      .put(`/api/v1/stores/${STORE_A_ID}/variants/${VARIANT_A1_ID}/inventory`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ onHand: 10, lowStockThreshold: 5 })
      .expect(200);
    const itemId = init.body.data.id as string;

    // Restock +15 -> onHand=25, available=25
    const restockRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/${itemId}/adjustments`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({ operation: 'restock', quantity: 15, note: 'PO #101' })
      .expect(200);
    expect(restockRes.body.data.inventory.onHand).toBe(25);
    expect(restockRes.body.data.inventory.available).toBe(25);
    expect(restockRes.body.data.movement).toMatchObject({ delta: 15, reason: 'restock' });

    // Adjustment decrease -5 -> onHand=20
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/${itemId}/adjustments`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ operation: 'decrease', quantity: 5, reason: 'adjustment', note: 'Damaged box' })
      .expect(200);

    // Reserve 8 -> reserved=8, available=12
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({
        idempotencyKey: 'hold-for-adjust-check',
        items: [{ inventoryItemId: itemId, quantity: 8 }],
      })
      .expect(201);

    // Cannot reduce onHand below reserved (8) -> 409 INSUFFICIENT_STOCK
    const belowReserved = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/${itemId}/adjustments`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ operation: 'set', targetOnHand: 7 })
      .expect(409);
    expect(belowReserved.body.error.code).toBe('INSUFFICIENT_STOCK');

    // Adjustment set to 12 -> delta = -8, onHand=12, reserved=8, available=4 (lowStock <= 5)
    const setRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/${itemId}/adjustments`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ operation: 'set', targetOnHand: 12, note: 'Cycle count' })
      .expect(200);
    expect(setRes.body.data.inventory).toMatchObject({
      onHand: 12,
      reserved: 8,
      available: 4,
      isLowStock: true,
    });
    expect(setRes.body.data.movement.delta).toBe(-8);

    // Update threshold via PATCH settings
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_A_ID}/inventory/${itemId}`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ lowStockThreshold: 6 })
      .expect(200);
    expect(patchRes.body.data.lowStockThreshold).toBe(6);

    // List with search & lowStockOnly filters
    const listRes = await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_A_ID}/inventory?lowStockOnly=true&search=MUG-BLK`)
      .set('Authorization', `Bearer token-${READ_ONLY_STAFF_ID}`)
      .expect(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].id).toBe(itemId);

    // Movement ledger reconciles cleanly: 10 + 15 - 5 - 8 = 12 (reservation created 0 movements)
    const movRes = await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_A_ID}/inventory/${itemId}/movements`)
      .set('Authorization', `Bearer token-${READ_ONLY_STAFF_ID}`)
      .expect(200);
    expect(movRes.body.meta.total).toBe(4);
    const ledgerSum = (movRes.body.data as Array<{ delta: number }>).reduce(
      (sum, m) => sum + m.delta,
      0,
    );
    expect(ledgerSum).toBe(12);
  });

  it('enforces atomic multi-item reservations, concurrent oversell protection, and idempotency vs 409 conflicts', async () => {
    const itemA = (
      await request(app.getHttpServer())
        .put(`/api/v1/stores/${STORE_A_ID}/variants/${VARIANT_A1_ID}/inventory`)
        .set('Authorization', `Bearer token-${OWNER_ID}`)
        .send({ onHand: 10 })
        .expect(200)
    ).body.data.id as string;

    const itemB = (
      await request(app.getHttpServer())
        .put(`/api/v1/stores/${STORE_A_ID}/variants/${VARIANT_A2_ID}/inventory`)
        .set('Authorization', `Bearer token-${OWNER_ID}`)
        .send({ onHand: 2 })
        .expect(200)
    ).body.data.id as string;

    // Atomic multi-item rollback: Item A has enough (4 <= 10), Item B is short (3 > 2) -> NONE reserved
    const failedMulti = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({
        idempotencyKey: 'atomic-rollback-1',
        items: [
          { inventoryItemId: itemA, quantity: 4 },
          { variantId: VARIANT_A2_ID, quantity: 3 },
        ],
      })
      .expect(409);
    expect(failedMulti.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(prismaMock.db.inventoryItems.get(itemA)?.reserved).toBe(0);
    expect(prismaMock.db.inventoryItems.get(itemA)?.available).toBe(10);
    expect(prismaMock.db.reservationGroups.size).toBe(0);

    // Concurrent reservation attempts on scarce Item B (onHand=2, each requests 2)
    const [race1, race2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations`)
        .set('Authorization', `Bearer token-${OWNER_ID}`)
        .send({
          idempotencyKey: 'race-1',
          checkoutSessionId: CHECKOUT_A1_ID,
          items: [
            { inventoryItemId: itemA, quantity: 4 },
            { inventoryItemId: itemB, quantity: 2 },
          ],
        }),
      request(app.getHttpServer())
        .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations`)
        .set('Authorization', `Bearer token-${OWNER_ID}`)
        .send({
          idempotencyKey: 'race-2',
          items: [
            { variantId: VARIANT_A2_ID, quantity: 2 },
            { variantId: VARIANT_A1_ID, quantity: 4 },
          ],
        }),
    ]);

    const statuses = [race1.status, race2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    expect(prismaMock.db.inventoryItems.get(itemB)?.reserved).toBe(2);
    expect(prismaMock.db.inventoryItems.get(itemB)?.available).toBe(0);
    expect(prismaMock.db.inventoryItems.get(itemA)?.reserved).toBe(4);
    expect(prismaMock.db.inventoryItems.get(itemA)?.available).toBe(6);

    // Idempotent replay of race-1 (using reversed item order & variantId) returns identical group without touching stock
    const replay = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({
        idempotencyKey: 'race-1',
        checkoutSessionId: CHECKOUT_A1_ID,
        items: [
          { variantId: VARIANT_A2_ID, quantity: 2 },
          { variantId: VARIANT_A1_ID, quantity: 4 },
        ],
      })
      .expect(201);
    const winningGroupId = (
      race1.status === 201 ? race1.body.data.id : race2.body.data.id
    ) as string;
    expect(replay.body.data.id).toBe(winningGroupId);
    expect(prismaMock.db.inventoryItems.get(itemA)?.reserved).toBe(4);

    // Reusing same idempotencyKey with different payload -> 409 IDEMPOTENCY_CONFLICT
    const conflict = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({
        idempotencyKey: 'race-1',
        checkoutSessionId: CHECKOUT_A1_ID,
        items: [
          { inventoryItemId: itemA, quantity: 5 },
          { inventoryItemId: itemB, quantity: 2 },
        ],
      })
      .expect(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('handles confirmation, release, expiry, double operations, expired confirmations, and full movement/audit reconciliation', async () => {
    const itemA = (
      await request(app.getHttpServer())
        .put(`/api/v1/stores/${STORE_A_ID}/variants/${VARIANT_A1_ID}/inventory`)
        .set('Authorization', `Bearer token-${OWNER_ID}`)
        .send({ onHand: 15 })
        .expect(200)
    ).body.data.id as string;

    // 1. Reserve 5 -> confirm -> double confirm
    const res1 = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .set('Idempotency-Key', 'group-confirm-1')
      .send({ items: [{ inventoryItemId: itemA, quantity: 5 }] })
      .expect(201);
    const gConfirm = res1.body.data.id as string;
    expect(prismaMock.db.inventoryItems.get(itemA)).toMatchObject({
      onHand: 15,
      reserved: 5,
      available: 10,
    });
    expect(prismaMock.db.inventoryMovements).toHaveLength(1); // still only initial

    const confirmed = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations/${gConfirm}/confirm`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .expect(200);
    expect(confirmed.body.data.status).toBe(StockReservationStatus.confirmed);
    expect(confirmed.body.data.confirmedAt).toBeTruthy();
    expect(prismaMock.db.inventoryItems.get(itemA)).toMatchObject({
      onHand: 10,
      reserved: 0,
      available: 10,
    });
    expect(prismaMock.db.inventoryMovements).toHaveLength(2);
    expect(prismaMock.db.inventoryMovements[1]).toMatchObject({
      delta: -5,
      reason: InventoryMovementReason.sale,
    });

    // Double confirmation is idempotent and adds no second movement
    const doubleConfirm = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations/${gConfirm}/confirm`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .expect(200);
    expect(doubleConfirm.body.data.status).toBe(StockReservationStatus.confirmed);
    expect(prismaMock.db.inventoryItems.get(itemA)?.onHand).toBe(10);
    expect(prismaMock.db.inventoryMovements).toHaveLength(2);

    // Cannot release an already-confirmed group -> 409
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations/${gConfirm}/release`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .expect(409);

    // 2. Reserve 3 -> release -> double release -> confirm after release fails
    const res2 = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({
        idempotencyKey: 'group-release-1',
        items: [{ inventoryItemId: itemA, quantity: 3 }],
      })
      .expect(201);
    const gRelease = res2.body.data.id as string;
    expect(prismaMock.db.inventoryItems.get(itemA)).toMatchObject({
      onHand: 10,
      reserved: 3,
      available: 7,
    });

    const released = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations/${gRelease}/release`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .expect(200);
    expect(released.body.data.status).toBe(StockReservationStatus.released);
    expect(prismaMock.db.inventoryItems.get(itemA)).toMatchObject({
      onHand: 10,
      reserved: 0,
      available: 10,
    });
    expect(prismaMock.db.inventoryMovements).toHaveLength(2); // release creates no physical movement

    // Double release is idempotent; confirm after release returns 409
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations/${gRelease}/release`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations/${gRelease}/confirm`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .expect(409);

    // 3. Overdue group -> confirm rejected (409 RESERVATION_EXPIRED) -> sweep expire releases reserved
    const res3 = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({
        idempotencyKey: 'group-expire-1',
        items: [{ inventoryItemId: itemA, quantity: 4 }],
      })
      .expect(201);
    const gExpire = res3.body.data.id as string;
    // Simulate clock passing expiry timestamp
    const storedGroup = prismaMock.db.reservationGroups.get(gExpire)!;
    prismaMock.db.reservationGroups.set(gExpire, {
      ...storedGroup,
      expiresAt: new Date(Date.now() - 5_000),
    });

    const expiredConfirm = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations/${gExpire}/confirm`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .expect(409);
    expect(expiredConfirm.body.error.code).toBe('RESERVATION_EXPIRED');

    const expireSweep = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations/expire`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({})
      .expect(200);
    expect(expireSweep.body.data.expiredGroupCount).toBe(1);
    expect(expireSweep.body.data.expiredGroupIds).toEqual([gExpire]);
    expect(prismaMock.db.inventoryItems.get(itemA)).toMatchObject({
      onHand: 10,
      reserved: 0,
      available: 10,
    });
    expect(prismaMock.db.inventoryMovements).toHaveLength(2); // expiry creates no physical movement

    // Second expiry sweep is idempotent (0 expired) and confirming already-expired group returns 409
    const secondSweep = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations/expire`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({})
      .expect(200);
    expect(secondSweep.body.data.expiredGroupCount).toBe(0);

    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations/${gExpire}/confirm`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .expect(409);

    // Final ledger reconciliation: 15 (initial) - 5 (sale) = 10 === onHand
    const totalMovementsDelta = prismaMock.db.inventoryMovements.reduce((s, m) => s + m.delta, 0);
    expect(totalMovementsDelta).toBe(10);
    expect(totalMovementsDelta).toBe(prismaMock.db.inventoryItems.get(itemA)?.onHand);

    // Audit log assertions
    const auditActions = prismaMock.db.auditLogs.map((a) => a['action']);
    expect(auditActions).toEqual(
      expect.arrayContaining([
        'inventory_item.initialized',
        'inventory_reservation.created',
        'inventory_reservation.confirmed',
        'inventory_reservation.released',
        'inventory_reservation.expired',
      ]),
    );
  });

  it('enforces authentication and granular inventory:read / inventory:write RBAC permissions', async () => {
    await request(app.getHttpServer()).get(`/api/v1/stores/${STORE_A_ID}/inventory`).expect(401);

    await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_A_ID}/inventory`)
      .set('Authorization', `Bearer token-${NO_INV_STAFF_ID}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_A_ID}/inventory`)
      .set('Authorization', `Bearer token-${READ_ONLY_STAFF_ID}`)
      .expect(200);

    await request(app.getHttpServer())
      .put(`/api/v1/stores/${STORE_A_ID}/variants/${VARIANT_A1_ID}/inventory`)
      .set('Authorization', `Bearer token-${READ_ONLY_STAFF_ID}`)
      .send({ onHand: 10 })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations`)
      .set('Authorization', `Bearer token-${READ_ONLY_STAFF_ID}`)
      .send({
        idempotencyKey: 'forbidden-reserve',
        items: [{ variantId: VARIANT_A1_ID, quantity: 1 }],
      })
      .expect(403);
  });

  it('handles concurrent same-key replays, checkout reference pairing, mass assignment rejection, and suspended store blocks', async () => {
    const itemA = (
      await request(app.getHttpServer())
        .put(`/api/v1/stores/${STORE_A_ID}/variants/${VARIANT_A1_ID}/inventory`)
        .set('Authorization', `Bearer token-${OWNER_ID}`)
        .send({ onHand: 2 })
        .expect(200)
    ).body.data.id as string;

    // Concurrent same-idempotency-key requests competing for the last 2 units must BOTH succeed with the same group
    const [concurrent1, concurrent2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations`)
        .set('Authorization', `Bearer token-${OWNER_ID}`)
        .send({
          idempotencyKey: 'concurrent-same-key-1',
          checkoutSessionId: CHECKOUT_A1_ID,
          items: [{ inventoryItemId: itemA, quantity: 2 }],
        }),
      request(app.getHttpServer())
        .post(`/api/v1/stores/${STORE_A_ID}/inventory/reservations`)
        .set('Authorization', `Bearer token-${OWNER_ID}`)
        .send({
          idempotencyKey: 'concurrent-same-key-1',
          checkoutSessionId: CHECKOUT_A1_ID,
          items: [{ variantId: VARIANT_A1_ID, quantity: 2 }],
        }),
    ]);

    expect(concurrent1.status).toBe(201);
    expect(concurrent2.status).toBe(201);
    expect(concurrent1.body.data.id).toBe(concurrent2.body.data.id);
    expect(prismaMock.db.inventoryItems.get(itemA)?.reserved).toBe(2);

    // Confirming checkout-linked group records checkout_session reference cleanly
    await request(app.getHttpServer())
      .post(
        `/api/v1/stores/${STORE_A_ID}/inventory/reservations/${concurrent1.body.data.id}/confirm`,
      )
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .expect(200);
    expect(prismaMock.db.inventoryMovements[1]).toMatchObject({
      reason: InventoryMovementReason.sale,
      referenceType: 'checkout_session',
      referenceId: CHECKOUT_A1_ID,
    });

    // Mass-assignment / unknown properties are rejected with 400 VALIDATION_ERROR
    await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_A_ID}/inventory/${itemA}`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ lowStockThreshold: 2, onHand: 999, available: 999 })
      .expect(400);

    // Suspended store permits GET (200) and blocks mutations (403 STORE_SUSPENDED)
    await request(app.getHttpServer())
      .get(`/api/v1/stores/${SUSPENDED_STORE_ID}/inventory`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .expect(200);

    const suspendedWrite = await request(app.getHttpServer())
      .put(`/api/v1/stores/${SUSPENDED_STORE_ID}/variants/${VARIANT_A1_ID}/inventory`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ onHand: 5 })
      .expect(403);
    expect(suspendedWrite.body.error.code).toBe('STORE_SUSPENDED');
  });
});
