import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  InventoryMovementReason,
  MemberStatus,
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
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { PlatformAdminGuard } from '../src/common/guards/platform-admin.guard';
import { StoreMemberGuard } from '../src/common/guards/store-member.guard';
import { validateEnv } from '../src/config/env.validation';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { CatalogModule } from '../src/modules/catalog/catalog.module';
import { StoresModule } from '../src/modules/stores/stores.module';
import { SupabaseModule } from '../src/modules/supabase/supabase.module';
import { SupabaseService } from '../src/modules/supabase/supabase.service';

const OWNER_A_ID = '30000000-0000-4000-8000-000000000001';
const OWNER_B_ID = '30000000-0000-4000-8000-000000000002';
const STORE_A_ID = '40000000-0000-4000-8000-000000000001';
const STORE_B_ID = '40000000-0000-4000-8000-000000000002';
const STARTER_PLAN_ID = '10000000-0000-4000-8000-000000000001';

interface CategoryRow {
  id: string;
  storeId: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface ProductRow {
  id: string;
  storeId: string;
  title: string;
  slug: string;
  description: string | null;
  status: ProductStatus;
  basePrice: number;
  compareAtPrice: number | null;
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
  price: number;
  compareAtPrice: number | null;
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

interface ProductMediaRow {
  id: string;
  storeId: string;
  productId: string;
  storagePath: string;
  altText: string | null;
  mimeType: string | null;
  sizeBytes: bigint | null;
  sortOrder: number;
  isPrimary: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function createInMemoryCatalogPrisma() {
  const starterPlan = {
    id: STARTER_PLAN_ID,
    code: 'starter',
    name: 'Starter',
    isActive: true,
    entitlements: [{ key: 'max_products', limitValue: 25, featureEnabled: true }],
  };

  let state = {
    users: new Map<
      string,
      {
        id: string;
        email: string;
        fullName: string | null;
        avatarUrl: string | null;
        platformRole: PlatformRole;
        isActive: boolean;
      }
    >(),
    stores: new Map<
      string,
      {
        id: string;
        ownerId: string;
        name: string;
        slug: string;
        description: string | null;
        logoUrl: string | null;
        status: StoreStatus;
        defaultCurrency: string;
        timezone: string;
        settings: Record<string, unknown>;
        createdAt: Date;
        updatedAt: Date;
      }
    >(),
    storeMembers: new Map<
      string,
      {
        id: string;
        storeId: string;
        userId: string;
        role: StoreRole;
        permissions: unknown;
        status: MemberStatus;
      }
    >(),
    subscriptions: new Map<
      string,
      { id: string; storeId: string; planId: string; status: SubscriptionStatus; createdAt: Date }
    >(),
    categories: new Map<string, CategoryRow>(),
    products: new Map<string, ProductRow>(),
    productCategories: [] as Array<{
      storeId: string;
      productId: string;
      categoryId: string;
      createdAt: Date;
    }>,
    variants: new Map<string, VariantRow>(),
    inventoryItems: new Map<string, InventoryItemRow>(),
    inventoryMovements: [] as InventoryMovementRow[],
    media: new Map<string, ProductMediaRow>(),
    auditLogs: [] as Array<{
      id: string;
      action: string;
      storeId: string | null;
      resourceId: string | null;
    }>,
  };

  function hydrateProduct(db: typeof state, p: ProductRow, include?: Record<string, unknown>) {
    const store = db.stores.get(p.storeId)!;
    const pcs = db.productCategories
      .filter((pc) => pc.productId === p.id)
      .map((pc) => ({ ...pc, category: db.categories.get(pc.categoryId)! }))
      .filter((pc) => Boolean(pc.category));
    const media = Array.from(db.media.values())
      .filter((m) => m.productId === p.id)
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder);
    const onlyActiveVariants = Boolean(
      (include?.['variants'] as { where?: { isActive?: boolean } } | undefined)?.where?.isActive,
    );
    const variants = Array.from(db.variants.values())
      .filter((v) => v.productId === p.id && (!onlyActiveVariants || v.isActive))
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
      .map((v) => ({
        ...v,
        inventoryItem:
          Array.from(db.inventoryItems.values()).find((inv) => inv.variantId === v.id) ?? null,
      }));

    return {
      ...p,
      store,
      productCategories: pcs,
      media,
      variants,
    };
  }

  function matchProductWhere(
    db: typeof state,
    p: ProductRow,
    where: Record<string, unknown>,
  ): boolean {
    if (where['id']) {
      const idFilter = where['id'] as string | { not?: string };
      if (typeof idFilter === 'string' && p.id !== idFilter) return false;
      if (typeof idFilter === 'object' && idFilter.not && p.id === idFilter.not) return false;
    }
    if (where['storeId'] && p.storeId !== where['storeId']) return false;
    if (where['slug'] && p.slug !== where['slug']) return false;
    if (where['status'] && p.status !== where['status']) return false;
    if ('deletedAt' in where) {
      if (where['deletedAt'] === null && p.deletedAt !== null) return false;
    }

    if (where['store']) {
      const sw = where['store'] as Record<string, unknown>;
      const store = db.stores.get(p.storeId);
      if (!store) return false;
      if (sw['status'] && store.status !== sw['status']) return false;
      if (sw['slug'] && store.slug !== sw['slug']) return false;
    }

    if (where['basePrice']) {
      const bp = where['basePrice'] as { gte?: number; lte?: number };
      if (bp.gte !== undefined && p.basePrice < bp.gte) return false;
      if (bp.lte !== undefined && p.basePrice > bp.lte) return false;
    }

    if (where['productCategories']) {
      const pcSome = (where['productCategories'] as { some?: Record<string, unknown> }).some;
      if (pcSome) {
        const links = db.productCategories.filter((pc) => pc.productId === p.id);
        const matched = links.some((pc) => {
          if (
            pcSome['categoryId'] &&
            typeof pcSome['categoryId'] === 'string' &&
            pc.categoryId !== pcSome['categoryId']
          ) {
            return false;
          }
          if (pcSome['categoryId'] && typeof pcSome['categoryId'] === 'object') {
            const inList = (pcSome['categoryId'] as { in?: string[] }).in;
            if (inList && !inList.includes(pc.categoryId)) return false;
          }
          if (pcSome['category']) {
            const catWhere = pcSome['category'] as Record<string, unknown>;
            const cat = db.categories.get(pc.categoryId);
            if (!cat) return false;
            if (catWhere['isActive'] !== undefined && cat.isActive !== catWhere['isActive'])
              return false;
            if (catWhere['id'] && cat.id !== catWhere['id']) return false;
            if (catWhere['slug'] && cat.slug !== catWhere['slug']) return false;
          }
          return true;
        });
        if (!matched) return false;
      }
    }

    if (Array.isArray(where['OR'])) {
      const ors = where['OR'] as Array<Record<string, unknown>>;
      const anyMatched = ors.some((clause) => {
        if (clause['title']) {
          const term = ((clause['title'] as { contains: string }).contains ?? '').toLowerCase();
          return p.title.toLowerCase().includes(term);
        }
        if (clause['description']) {
          const term = (
            (clause['description'] as { contains: string }).contains ?? ''
          ).toLowerCase();
          return (p.description ?? '').toLowerCase().includes(term);
        }
        if (clause['slug']) {
          const term = ((clause['slug'] as { contains: string }).contains ?? '').toLowerCase();
          return p.slug.toLowerCase().includes(term);
        }
        if (clause['store']) {
          const term = (
            (clause['store'] as { name?: { contains: string } }).name?.contains ?? ''
          ).toLowerCase();
          const store = db.stores.get(p.storeId);
          return (store?.name ?? '').toLowerCase().includes(term);
        }
        if (clause['storeId']) {
          return p.storeId === clause['storeId'];
        }
        if (clause['productCategories']) {
          return matchProductWhere(db, p, { productCategories: clause['productCategories'] });
        }
        if (clause['variants']) {
          const some = (
            clause['variants'] as { some?: { sku?: { contains?: string }; isActive?: boolean } }
          ).some;
          const term = (some?.sku?.contains ?? '').toLowerCase();
          return Array.from(db.variants.values()).some(
            (v) =>
              v.productId === p.id &&
              (!some?.isActive || v.isActive) &&
              v.sku.toLowerCase().includes(term),
          );
        }
        return false;
      });
      if (!anyMatched) return false;
    }

    return true;
  }

  function buildTx(db: typeof state) {
    return {
      user: {
        findUnique: async ({ where }: { where: { id?: string } }) =>
          where.id ? (db.users.get(where.id) ?? null) : null,
      },
      store: {
        findUnique: async ({ where }: { where: { id?: string } }) =>
          where.id ? (db.stores.get(where.id) ?? null) : null,
        findFirst: async ({ where }: { where: { slug?: string; status?: StoreStatus } }) => {
          const found = Array.from(db.stores.values()).find(
            (s) =>
              (!where.slug || s.slug === where.slug) &&
              (!where.status || s.status === where.status),
          );
          if (!found) return null;
          const activeCount = Array.from(db.products.values()).filter(
            (p) =>
              p.storeId === found.id && p.status === ProductStatus.active && p.deletedAt === null,
          ).length;
          return { ...found, _count: { products: activeCount } };
        },
        count: async ({ where }: { where: Record<string, unknown> }) =>
          Array.from(db.stores.values()).filter(
            (s) => !where['status'] || s.status === where['status'],
          ).length,
        findMany: async ({
          where,
          skip = 0,
          take = 20,
        }: {
          where: Record<string, unknown>;
          skip?: number;
          take?: number;
        }) => {
          const list = Array.from(db.stores.values()).filter((s) => {
            if (where['status'] && s.status !== where['status']) return false;
            if (Array.isArray(where['OR'])) {
              const first = where['OR'][0] as { name?: { contains?: string } } | undefined;
              const term = (first?.name?.contains ?? '').toLowerCase();
              if (
                term &&
                !s.name.toLowerCase().includes(term) &&
                !s.slug.toLowerCase().includes(term)
              ) {
                return false;
              }
            }
            return true;
          });
          return list.slice(skip, skip + take).map((s) => ({
            ...s,
            _count: {
              products: Array.from(db.products.values()).filter(
                (p) =>
                  p.storeId === s.id && p.status === ProductStatus.active && p.deletedAt === null,
              ).length,
            },
          }));
        },
      },
      storeMember: {
        findUnique: async ({
          where,
        }: {
          where: { storeId_userId: { storeId: string; userId: string } };
        }) => {
          const m = Array.from(db.storeMembers.values()).find(
            (r) =>
              r.storeId === where.storeId_userId.storeId &&
              r.userId === where.storeId_userId.userId,
          );
          if (!m) return null;
          return { ...m, store: db.stores.get(m.storeId)!, user: db.users.get(m.userId)! };
        },
      },
      subscription: {
        findFirst: async ({ where }: { where: { storeId: string } }) => {
          const sub = Array.from(db.subscriptions.values()).find(
            (s) => s.storeId === where.storeId,
          );
          return sub ? { ...sub, plan: starterPlan } : null;
        },
      },
      category: {
        findFirst: async ({ where }: { where: { id?: string; storeId?: string } }) =>
          Array.from(db.categories.values()).find(
            (c) =>
              (!where.id || c.id === where.id) && (!where.storeId || c.storeId === where.storeId),
          ) ?? null,
        findMany: async ({ where }: { where: Record<string, unknown> }) => {
          return Array.from(db.categories.values())
            .filter((c) => {
              if (where['storeId'] && c.storeId !== where['storeId']) return false;
              if (where['isActive'] !== undefined && c.isActive !== where['isActive']) return false;
              if (where['store']) {
                const st = db.stores.get(c.storeId);
                const sw = where['store'] as { status?: StoreStatus; slug?: string };
                if (!st) return false;
                if (sw.status && st.status !== sw.status) return false;
                if (sw.slug && st.slug !== sw.slug) return false;
              }
              return true;
            })
            .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
            .map((c) => ({
              ...c,
              _count: {
                productCategories: db.productCategories.filter((pc) => {
                  if (pc.categoryId !== c.id) return false;
                  const p = db.products.get(pc.productId);
                  return Boolean(
                    p &&
                    p.deletedAt === null &&
                    (!where['isActive'] || p.status === ProductStatus.active),
                  );
                }).length,
              },
            }));
        },
        count: async ({ where }: { where: { id?: { in: string[] }; storeId?: string } }) =>
          Array.from(db.categories.values()).filter(
            (c) =>
              (!where.storeId || c.storeId === where.storeId) &&
              (!where.id?.in || where.id.in.includes(c.id)),
          ).length,
        create: async ({ data }: { data: Omit<CategoryRow, 'id' | 'createdAt' | 'updatedAt'> }) => {
          const dup = Array.from(db.categories.values()).find(
            (c) => c.storeId === data.storeId && c.slug === data.slug,
          );
          if (dup) {
            const e = new Error('Unique violation') as Error & { code: string };
            e.code = 'P2002';
            throw e;
          }
          const now = new Date();
          const row: CategoryRow = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
          db.categories.set(row.id, row);
          return { ...row, _count: { productCategories: 0 } };
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const existing = db.categories.get(where.id)!;
          let parentId = existing.parentId;
          if (data['parent'] && typeof data['parent'] === 'object') {
            const p = data['parent'] as { connect?: { id: string }; disconnect?: boolean };
            if (p.disconnect) parentId = null;
            if (p.connect) parentId = p.connect.id;
          }
          const updated: CategoryRow = {
            ...existing,
            ...(data['name'] !== undefined ? { name: data['name'] as string } : {}),
            ...(data['slug'] !== undefined ? { slug: data['slug'] as string } : {}),
            ...(data['description'] !== undefined
              ? { description: data['description'] as string | null }
              : {}),
            ...(data['sortOrder'] !== undefined ? { sortOrder: data['sortOrder'] as number } : {}),
            ...(data['isActive'] !== undefined ? { isActive: data['isActive'] as boolean } : {}),
            parentId,
            updatedAt: new Date(),
          };
          db.categories.set(updated.id, updated);
          return { ...updated, _count: { productCategories: 0 } };
        },
        delete: async ({ where }: { where: { id: string } }) => {
          const existing = db.categories.get(where.id)!;
          db.categories.delete(where.id);
          return existing;
        },
      },
      product: {
        count: async ({ where }: { where: Record<string, unknown> }) =>
          Array.from(db.products.values()).filter((p) => matchProductWhere(db, p, where)).length,
        findFirst: async ({
          where,
          include,
        }: {
          where: Record<string, unknown>;
          include?: Record<string, unknown>;
        }) => {
          const found = Array.from(db.products.values()).find((p) =>
            matchProductWhere(db, p, where),
          );
          if (!found) return null;
          return include ? hydrateProduct(db, found, include) : found;
        },
        findMany: async ({
          where,
          skip = 0,
          take = 20,
          orderBy,
          include,
        }: {
          where: Record<string, unknown>;
          skip?: number;
          take?: number;
          orderBy?: Record<string, 'asc' | 'desc'>;
          include?: Record<string, unknown>;
        }) => {
          const list = Array.from(db.products.values()).filter((p) =>
            matchProductWhere(db, p, where),
          );
          if (orderBy?.['basePrice']) {
            const dir = orderBy['basePrice'] === 'asc' ? 1 : -1;
            list.sort((a, b) => (a.basePrice - b.basePrice) * dir);
          } else {
            list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
          }
          return list
            .slice(skip, skip + take)
            .map((p) => (include ? hydrateProduct(db, p, include) : p));
        },
        create: async ({
          data,
        }: {
          data: Omit<ProductRow, 'id' | 'deletedAt' | 'createdAt' | 'updatedAt'>;
        }) => {
          const dup = Array.from(db.products.values()).find(
            (p) => p.storeId === data.storeId && p.slug === data.slug,
          );
          if (dup) {
            const e = new Error('Unique violation') as Error & {
              code: string;
              meta?: { target: string[] };
            };
            e.code = 'P2002';
            e.meta = { target: ['store_id', 'slug'] };
            throw e;
          }
          const now = new Date();
          const row: ProductRow = {
            id: randomUUID(),
            ...data,
            deletedAt: null,
            createdAt: now,
            updatedAt: now,
          };
          db.products.set(row.id, row);
          return row;
        },
        update: async ({ where, data }: { where: { id: string }; data: Partial<ProductRow> }) => {
          const existing = db.products.get(where.id)!;
          if (data.slug && data.slug !== existing.slug) {
            const dup = Array.from(db.products.values()).find(
              (p) => p.storeId === existing.storeId && p.slug === data.slug && p.id !== existing.id,
            );
            if (dup) {
              const e = new Error('Unique violation') as Error & {
                code: string;
                meta?: { target: string[] };
              };
              e.code = 'P2002';
              e.meta = { target: ['store_id', 'slug'] };
              throw e;
            }
          }
          const updated: ProductRow = { ...existing, ...data, updatedAt: new Date() };
          db.products.set(updated.id, updated);
          return updated;
        },
      },
      productCategory: {
        create: async ({
          data,
        }: {
          data: { storeId: string; productId: string; categoryId: string };
        }) => {
          const row = { ...data, createdAt: new Date() };
          db.productCategories.push(row);
          return row;
        },
        deleteMany: async ({ where }: { where: { productId: string; storeId: string } }) => {
          db.productCategories = db.productCategories.filter(
            (pc) => !(pc.productId === where.productId && pc.storeId === where.storeId),
          );
          return { count: 1 };
        },
      },
      productVariant: {
        findFirst: async ({
          where,
          include,
        }: {
          where: { id?: string; productId?: string; storeId?: string };
          include?: { inventoryItem?: unknown };
        }) => {
          const found = Array.from(db.variants.values()).find(
            (v) =>
              (!where.id || v.id === where.id) &&
              (!where.productId || v.productId === where.productId) &&
              (!where.storeId || v.storeId === where.storeId),
          );
          if (!found) return null;
          if (!include?.inventoryItem) return found;
          const inv =
            Array.from(db.inventoryItems.values()).find((i) => i.variantId === found.id) ?? null;
          if (!inv) return { ...found, inventoryItem: null };
          const movements = db.inventoryMovements
            .filter((m) => m.inventoryItemId === inv.id)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
          return { ...found, inventoryItem: { ...inv, movements } };
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { productId: string; storeId: string; isDefault?: boolean; id?: { not: string } };
          data: Partial<VariantRow>;
        }) => {
          for (const v of db.variants.values()) {
            if (
              v.productId === where.productId &&
              v.storeId === where.storeId &&
              (where.isDefault === undefined || v.isDefault === where.isDefault) &&
              (!where.id?.not || v.id !== where.id.not)
            ) {
              db.variants.set(v.id, { ...v, ...data });
            }
          }
          return { count: 1 };
        },
        create: async ({ data }: { data: Omit<VariantRow, 'id' | 'createdAt' | 'updatedAt'> }) => {
          const dup = Array.from(db.variants.values()).find(
            (v) => v.storeId === data.storeId && v.sku === data.sku,
          );
          if (dup) {
            const e = new Error('Unique violation') as Error & {
              code: string;
              meta?: { target: string[] };
            };
            e.code = 'P2002';
            e.meta = { target: ['store_id', 'sku'] };
            throw e;
          }
          const now = new Date();
          const row: VariantRow = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
          db.variants.set(row.id, row);
          return row;
        },
        update: async ({ where, data }: { where: { id: string }; data: Partial<VariantRow> }) => {
          const existing = db.variants.get(where.id)!;
          if (data.sku && data.sku !== existing.sku) {
            const dup = Array.from(db.variants.values()).find(
              (v) => v.storeId === existing.storeId && v.sku === data.sku && v.id !== existing.id,
            );
            if (dup) {
              const e = new Error('Unique violation') as Error & {
                code: string;
                meta?: { target: string[] };
              };
              e.code = 'P2002';
              e.meta = { target: ['store_id', 'sku'] };
              throw e;
            }
          }
          const updated: VariantRow = { ...existing, ...data, updatedAt: new Date() };
          db.variants.set(updated.id, updated);
          const inv =
            Array.from(db.inventoryItems.values()).find((i) => i.variantId === updated.id) ?? null;
          return { ...updated, inventoryItem: inv };
        },
        delete: async ({ where }: { where: { id: string } }) => {
          const existing = db.variants.get(where.id)!;
          db.variants.delete(where.id);
          return existing;
        },
      },
      inventoryItem: {
        create: async ({
          data,
        }: {
          data: Omit<InventoryItemRow, 'id' | 'createdAt' | 'updatedAt'>;
        }) => {
          const now = new Date();
          const row: InventoryItemRow = {
            id: randomUUID(),
            ...data,
            createdAt: now,
            updatedAt: now,
          };
          db.inventoryItems.set(row.id, row);
          return row;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<InventoryItemRow>;
        }) => {
          const existing = db.inventoryItems.get(where.id)!;
          const updated: InventoryItemRow = { ...existing, ...data, updatedAt: new Date() };
          db.inventoryItems.set(updated.id, updated);
          return updated;
        },
      },
      inventoryMovement: {
        create: async ({ data }: { data: Omit<InventoryMovementRow, 'id' | 'createdAt'> }) => {
          const row: InventoryMovementRow = { id: randomUUID(), ...data, createdAt: new Date() };
          db.inventoryMovements.push(row);
          return row;
        },
      },
      productMedia: {
        findFirst: async ({
          where,
        }: {
          where: { id?: string; productId?: string; storeId?: string };
        }) =>
          Array.from(db.media.values()).find(
            (m) =>
              (!where.id || m.id === where.id) &&
              (!where.productId || m.productId === where.productId) &&
              (!where.storeId || m.storeId === where.storeId),
          ) ?? null,
        updateMany: async ({
          where,
          data,
        }: {
          where: { productId: string; storeId: string; isPrimary?: boolean; id?: { not: string } };
          data: Partial<ProductMediaRow>;
        }) => {
          for (const m of db.media.values()) {
            if (
              m.productId === where.productId &&
              m.storeId === where.storeId &&
              (where.isPrimary === undefined || m.isPrimary === where.isPrimary) &&
              (!where.id?.not || m.id !== where.id.not)
            ) {
              db.media.set(m.id, { ...m, ...data });
            }
          }
          return { count: 1 };
        },
        create: async ({
          data,
        }: {
          data: Omit<ProductMediaRow, 'id' | 'createdAt' | 'updatedAt'>;
        }) => {
          const now = new Date();
          const row: ProductMediaRow = {
            id: randomUUID(),
            ...data,
            createdAt: now,
            updatedAt: now,
          };
          db.media.set(row.id, row);
          return row;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<ProductMediaRow>;
        }) => {
          const existing = db.media.get(where.id)!;
          const updated: ProductMediaRow = { ...existing, ...data, updatedAt: new Date() };
          db.media.set(updated.id, updated);
          return updated;
        },
        delete: async ({ where }: { where: { id: string } }) => {
          const existing = db.media.get(where.id)!;
          db.media.delete(where.id);
          return existing;
        },
      },
      auditLog: {
        create: async ({
          data,
        }: {
          data: { action: string; storeId?: string | null; resourceId?: string | null };
        }) => {
          const row = {
            id: randomUUID(),
            action: data.action,
            storeId: data.storeId ?? null,
            resourceId: data.resourceId ?? null,
          };
          db.auditLogs.push(row);
          return row;
        },
      },
    };
  }

  return {
    get state() {
      return state;
    },
    reset() {
      state.users.clear();
      state.stores.clear();
      state.storeMembers.clear();
      state.subscriptions.clear();
      state.categories.clear();
      state.products.clear();
      state.productCategories = [];
      state.variants.clear();
      state.inventoryItems.clear();
      state.inventoryMovements = [];
      state.media.clear();
      state.auditLogs = [];
    },
    get client() {
      return {
        ...buildTx(state),
        $transaction: async <T>(fn: (tx: ReturnType<typeof buildTx>) => Promise<T>): Promise<T> => {
          const snapshot: typeof state = {
            users: new Map(state.users),
            stores: new Map(state.stores),
            storeMembers: new Map(state.storeMembers),
            subscriptions: new Map(state.subscriptions),
            categories: new Map(state.categories),
            products: new Map(state.products),
            productCategories: [...state.productCategories],
            variants: new Map(state.variants),
            inventoryItems: new Map(state.inventoryItems),
            inventoryMovements: [...state.inventoryMovements],
            media: new Map(state.media),
            auditLogs: [...state.auditLogs],
          };
          const result = await fn(buildTx(snapshot));
          state = snapshot;
          return result;
        },
      };
    },
  };
}

describe('Phase 2: Storefront & Merchant Catalog E2E', () => {
  let app: INestApplication;
  let signJwt: (sub: string, email: string) => Promise<string>;
  const db = createInMemoryCatalogPrisma();

  const prismaProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return (db.client as Record<PropertyKey, unknown>)[prop];
      },
    },
  );

  beforeAll(async () => {
    const jose = await import('jose');
    const { publicKey, privateKey } = await jose.generateKeyPair('ES256');
    const jwk = await jose.exportJWK(publicKey);
    jwk.kid = 'p2-key';
    jwk.alg = 'ES256';
    jwk.use = 'sig';

    signJwt = (sub, email) =>
      new jose.SignJWT({ sub, email, role: 'authenticated' })
        .setProtectedHeader({ alg: 'ES256', kid: 'p2-key' })
        .setIssuedAt()
        .setIssuer('https://test.supabase.co/auth/v1')
        .setAudience('authenticated')
        .setExpirationTime('1h')
        .sign(privateKey);

    const env = validateEnv({
      NODE_ENV: 'test',
      SUPABASE_URL: 'https://test.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      SUPABASE_SECRET_KEY: 'sb_secret_test',
      SUPABASE_JWKS: JSON.stringify({ keys: [jwk] }),
    });

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => env],
        }),
        PrismaModule,
        AuditModule,
        SupabaseModule,
        AuthModule,
        StoresModule,
        CatalogModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: PlatformAdminGuard },
        { provide: APP_GUARD, useClass: StoreMemberGuard },
        { provide: APP_GUARD, useClass: PermissionsGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaProxy)
      .overrideProvider(SupabaseService)
      .useValue({
        verifyUserToken: vi.fn().mockImplementation(async (token: string) => {
          const { payload } = await jose.jwtVerify(token, publicKey);
          return {
            userId: String(payload.sub),
            email: String(payload['email']),
          };
        }),
        getPublicProductMediaUrl: (path: string) =>
          `https://test.supabase.co/storage/v1/object/public/product-media/${path}`,
        createSignedProductMediaUpload: vi.fn().mockImplementation(async (path: string) => ({
          signedUrl: `https://test.supabase.co/storage/v1/upload/sign/product-media/${path}?token=t`,
          token: 't',
          path,
          publicUrl: `https://test.supabase.co/storage/v1/object/public/product-media/${path}`,
        })),
        removeProductMediaObject: vi.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  beforeEach(() => {
    db.reset();
    const now = new Date();
    db.state.users.set(OWNER_A_ID, {
      id: OWNER_A_ID,
      email: 'ownera@storeside.dev',
      fullName: 'Owner A',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    });
    db.state.users.set(OWNER_B_ID, {
      id: OWNER_B_ID,
      email: 'ownerb@storeside.dev',
      fullName: 'Owner B',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    });
    db.state.stores.set(STORE_A_ID, {
      id: STORE_A_ID,
      ownerId: OWNER_A_ID,
      name: 'Hearth & Kiln',
      slug: 'hearth-and-kiln',
      description: 'Hand-thrown stoneware',
      logoUrl: null,
      status: StoreStatus.active,
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      settings: {},
      createdAt: now,
      updatedAt: now,
    });
    db.state.stores.set(STORE_B_ID, {
      id: STORE_B_ID,
      ownerId: OWNER_B_ID,
      name: 'Verdant Apothecary',
      slug: 'verdant-apothecary',
      description: 'Botanical skincare',
      logoUrl: null,
      status: StoreStatus.active,
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      settings: {},
      createdAt: now,
      updatedAt: now,
    });
    db.state.storeMembers.set('m-a', {
      id: 'm-a',
      storeId: STORE_A_ID,
      userId: OWNER_A_ID,
      role: StoreRole.owner,
      permissions: ['*'],
      status: MemberStatus.active,
    });
    db.state.storeMembers.set('m-b', {
      id: 'm-b',
      storeId: STORE_B_ID,
      userId: OWNER_B_ID,
      role: StoreRole.owner,
      permissions: ['*'],
      status: MemberStatus.active,
    });
    db.state.subscriptions.set('sub-a', {
      id: 'sub-a',
      storeId: STORE_A_ID,
      planId: STARTER_PLAN_ID,
      status: SubscriptionStatus.active,
      createdAt: now,
    });
    db.state.subscriptions.set('sub-b', {
      id: 'sub-b',
      storeId: STORE_B_ID,
      planId: STARTER_PLAN_ID,
      status: SubscriptionStatus.active,
      createdAt: now,
    });
  });

  it('enforces authentication and cross-tenant isolation on merchant endpoints', async () => {
    const tokenA = await signJwt(OWNER_A_ID, 'ownera@storeside.dev');
    const tokenB = await signJwt(OWNER_B_ID, 'ownerb@storeside.dev');

    // Unauthenticated rejected
    await request(app.getHttpServer()).get(`/api/v1/stores/${STORE_A_ID}/products`).expect(401);

    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products`)
      .send({ title: 'Ceramic Cup', slug: 'ceramic-cup', basePrice: 499 })
      .expect(401);

    // Store B owner cannot access Store A products or categories
    await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_A_ID}/products`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(403);

    // Owner A creates category & product in Store A
    const catRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/categories`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Ceramics', slug: 'ceramics' })
      .expect(201);
    const catAId = catRes.body.data.id as string;

    const prodRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Pour-Over Carafe',
        slug: 'pour-over-carafe',
        basePrice: 1200,
        status: ProductStatus.active,
        categoryIds: [catAId],
      })
      .expect(201);
    const prodAId = prodRes.body.data.id as string;

    // Owner B cannot link Store A's category to Store B's product
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_B_ID}/products`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        title: 'Botanical Oil',
        slug: 'botanical-oil',
        basePrice: 900,
        categoryIds: [catAId],
      })
      .expect(400);

    // Owner B cannot mutate Store A's product even via Store B's route
    await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_B_ID}/products/${prodAId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ title: 'Hijacked' })
      .expect(404);
  });

  it('supports merchant CRUD, variants, inventory adjustments, media upload URLs, and soft delete', async () => {
    const tokenA = await signJwt(OWNER_A_ID, 'ownera@storeside.dev');

    // Invalid DTO rejected (negative price, bad slug)
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Bad', slug: 'INVALID SLUG!', basePrice: -10 })
      .expect(400);

    // Create draft product with initial variant
    const createRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Stoneware Mug',
        slug: 'stoneware-mug',
        description: 'Wheel-thrown mug',
        basePrice: 650,
        status: ProductStatus.draft,
        initialVariant: {
          title: 'Matte Moss',
          sku: 'MUG-MOSS-01',
          price: 650,
          initialStock: 10,
        },
      })
      .expect(201);

    const productId = createRes.body.data.id as string;
    const defaultVariantId = createRes.body.data.variants[0].id as string;
    expect(createRes.body.data.variants[0].inventory.onHand).toBe(10);

    // Draft product is NOT publicly visible
    const draftList = await request(app.getHttpServer())
      .get('/api/v1/storefront/products')
      .expect(200);
    expect(draftList.body.data).toHaveLength(0);

    await request(app.getHttpServer()).get('/api/v1/storefront/products/stoneware-mug').expect(404);

    // Duplicate SKU rejected with 409 SKU_TAKEN
    const dupSku = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/variants`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Duplicate', sku: 'MUG-MOSS-01', price: 700 })
      .expect(409);
    expect(dupSku.body.error.code).toBe('SKU_TAKEN');

    // Create second variant & adjust inventory
    const var2Res = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/variants`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Sandstone',
        sku: 'MUG-SAND-02',
        price: 680,
        initialStock: 5,
        isDefault: true,
      })
      .expect(201);
    const var2Id = var2Res.body.data.id as string;

    // Negative adjustment beyond stock rejected
    const negRes = await request(app.getHttpServer())
      .post(
        `/api/v1/stores/${STORE_A_ID}/products/${productId}/variants/${var2Id}/inventory/adjust`,
      )
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ delta: -10, reason: InventoryMovementReason.adjustment })
      .expect(400);
    expect(negRes.body.error.code).toBe('INVALID_INVENTORY_ADJUSTMENT');

    // Valid restock adjustment updates onHand & records movement
    const adjRes = await request(app.getHttpServer())
      .post(
        `/api/v1/stores/${STORE_A_ID}/products/${productId}/variants/${var2Id}/inventory/adjust`,
      )
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ delta: 7, reason: InventoryMovementReason.restock, note: 'Kiln batch 2' })
      .expect(200);
    expect(adjRes.body.data.onHand).toBe(12);
    expect(adjRes.body.data.available).toBe(12);

    // Media upload URL validation + registration
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media/upload-url`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ fileName: 'script.svg', mimeType: 'image/svg+xml', sizeBytes: 1000 })
      .expect(400);

    const signedRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media/upload-url`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ fileName: 'mug.jpg', mimeType: 'image/jpeg', sizeBytes: 120000 })
      .expect(200);

    const regMediaRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        storagePath: signedRes.body.data.storagePath,
        mimeType: 'image/jpeg',
        sizeBytes: 120000,
        altText: 'Stoneware mug',
        isPrimary: true,
      })
      .expect(201);
    expect(regMediaRes.body.data.isPrimary).toBe(true);
    expect(regMediaRes.body.data.url).toContain('product-media');

    // Publish product -> visible in public storefront
    await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_A_ID}/products/${productId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: ProductStatus.active })
      .expect(200);

    const detailRes = await request(app.getHttpServer())
      .get('/api/v1/storefront/products/stoneware-mug')
      .expect(200);
    expect(detailRes.body.data.variants).toHaveLength(2);
    expect(detailRes.body.data.media).toHaveLength(1);
    expect(detailRes.body.data.availableStock).toBe(22);

    // Delete first variant and soft-delete product -> hidden from storefront again
    await request(app.getHttpServer())
      .delete(`/api/v1/stores/${STORE_A_ID}/products/${productId}/variants/${defaultVariantId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/api/v1/stores/${STORE_A_ID}/products/${productId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    await request(app.getHttpServer()).get('/api/v1/storefront/products/stoneware-mug').expect(404);
  });

  it('supports storefront search, category/store/price filters, pagination, categories, and store discovery', async () => {
    const tokenA = await signJwt(OWNER_A_ID, 'ownera@storeside.dev');
    const tokenB = await signJwt(OWNER_B_ID, 'ownerb@storeside.dev');

    const catA = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/categories`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Tableware', slug: 'tableware' })
      .expect(201);
    const catAId = catA.body.data.id as string;

    const catChild = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/categories`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Drippers', slug: 'drippers', parentId: catAId })
      .expect(201);
    const catChildId = catChild.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Ceramic Pour-Over',
        slug: 'ceramic-pour-over',
        basePrice: 1400,
        status: ProductStatus.active,
        categoryIds: [catAId, catChildId],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Hidden Draft Vessel',
        slug: 'hidden-draft-vessel',
        basePrice: 500,
        status: ProductStatus.draft,
        categoryIds: [catAId],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_B_ID}/products`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        title: 'Meadow Facial Oil',
        slug: 'meadow-facial-oil',
        basePrice: 850,
        status: ProductStatus.active,
      })
      .expect(201);

    // Search & price filter
    const searchRes = await request(app.getHttpServer())
      .get('/api/v1/storefront/products?q=ceramic&minPrice=1000&maxPrice=2000&page=1&limit=1')
      .expect(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].slug).toBe('ceramic-pour-over');
    expect(searchRes.body.meta).toEqual({ page: 1, limit: 1, total: 1, totalPages: 1 });

    // Category filter & store filter
    const catFilterRes = await request(app.getHttpServer())
      .get(`/api/v1/storefront/products?categorySlug=drippers&storeId=${STORE_A_ID}`)
      .expect(200);
    expect(catFilterRes.body.data).toHaveLength(1);

    // Sort price-asc across all active products (draft excluded)
    const sortedRes = await request(app.getHttpServer())
      .get('/api/v1/storefront/products?sort=price-asc')
      .expect(200);
    expect(sortedRes.body.data).toHaveLength(2);
    expect(sortedRes.body.data[0].slug).toBe('meadow-facial-oil');
    expect(sortedRes.body.data[1].slug).toBe('ceramic-pour-over');

    // Public category hierarchy + counts (only active products counted)
    const catsRes = await request(app.getHttpServer())
      .get('/api/v1/storefront/categories')
      .expect(200);
    expect(catsRes.body.data).toHaveLength(1);
    expect(catsRes.body.data[0].slug).toBe('tableware');
    expect(catsRes.body.data[0].productCount).toBe(1);
    expect(catsRes.body.data[0].children).toHaveLength(1);
    expect(catsRes.body.data[0].children[0].slug).toBe('drippers');

    // Store discovery & handle lookup
    const storesRes = await request(app.getHttpServer())
      .get('/api/v1/storefront/stores?q=hearth')
      .expect(200);
    expect(storesRes.body.data).toHaveLength(1);
    expect(storesRes.body.data[0]).not.toHaveProperty('ownerId');
    expect(storesRes.body.data[0].productCount).toBe(1);

    const storeHandleRes = await request(app.getHttpServer())
      .get('/api/v1/storefront/stores/@hearth-and-kiln')
      .expect(200);
    expect(storeHandleRes.body.data.store.slug).toBe('hearth-and-kiln');
    expect(storeHandleRes.body.data.products).toHaveLength(1);

    await request(app.getHttpServer()).get('/api/v1/storefront/stores/unknown-store').expect(404);
  });
});
