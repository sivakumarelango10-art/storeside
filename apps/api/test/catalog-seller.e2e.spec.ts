import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  MemberStatus,
  PlatformRole,
  Prisma,
  ProductStatus,
  StoreRole,
  StoreStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.setup';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { PlatformAdminGuard } from '../src/common/guards/platform-admin.guard';
import { StoreMemberGuard } from '../src/common/guards/store-member.guard';
import { validateEnv } from '../src/config/env.validation';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { AuditModule } from '../src/modules/audit/audit.module';
import { CategoriesModule } from '../src/modules/categories/categories.module';
import { ProductsModule } from '../src/modules/products/products.module';
import { SupabaseModule } from '../src/modules/supabase/supabase.module';
import { SupabaseService } from '../src/modules/supabase/supabase.service';

const OWNER_ID = '30000000-0000-4000-8000-000000000001';
const MANAGER_ID = '30000000-0000-4000-8000-000000000002';
const STAFF_ID = '30000000-0000-4000-8000-000000000003';
const STORE_B_OWNER_ID = '30000000-0000-4000-8000-000000000004';
const SUSPENDED_MEMBER_ID = '30000000-0000-4000-8000-000000000005';

const STORE_A_ID = '40000000-0000-4000-8000-000000000001';
const STORE_B_ID = '40000000-0000-4000-8000-000000000002';
const SUSPENDED_STORE_ID = '40000000-0000-4000-8000-000000000003';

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

interface MediaRow {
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

interface ProductCategoryRow {
  storeId: string;
  productId: string;
  categoryId: string;
  createdAt: Date;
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

function createCatalogPrisma() {
  const users = new Map([
    [
      OWNER_ID,
      {
        id: OWNER_ID,
        email: 'owner@storeside.dev',
        fullName: 'Owner',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ],
    [
      MANAGER_ID,
      {
        id: MANAGER_ID,
        email: 'manager@storeside.dev',
        fullName: 'Manager',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ],
    [
      STAFF_ID,
      {
        id: STAFF_ID,
        email: 'staff@storeside.dev',
        fullName: 'Staff',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ],
    [
      STORE_B_OWNER_ID,
      {
        id: STORE_B_OWNER_ID,
        email: 'storeb@storeside.dev',
        fullName: 'Store B Owner',
        avatarUrl: null,
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ],
    [
      SUSPENDED_MEMBER_ID,
      {
        id: SUSPENDED_MEMBER_ID,
        email: 'suspended-member@storeside.dev',
        fullName: 'Suspended Member',
        avatarUrl: null,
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
        name: 'Craft Studio',
        slug: 'craft-studio',
        status: StoreStatus.active,
        defaultCurrency: 'INR',
      },
    ],
    [
      STORE_B_ID,
      {
        id: STORE_B_ID,
        name: 'Paper Goods',
        slug: 'paper-goods',
        status: StoreStatus.active,
        defaultCurrency: 'USD',
      },
    ],
    [
      SUSPENDED_STORE_ID,
      {
        id: SUSPENDED_STORE_ID,
        name: 'Paused Store',
        slug: 'paused-store',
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
      permissions: ['*'],
      status: MemberStatus.active,
    },
    {
      storeId: STORE_A_ID,
      userId: MANAGER_ID,
      role: StoreRole.manager,
      permissions: [],
      status: MemberStatus.active,
    },
    {
      storeId: STORE_A_ID,
      userId: STAFF_ID,
      role: StoreRole.staff,
      permissions: [],
      status: MemberStatus.active,
    },
    {
      storeId: STORE_A_ID,
      userId: SUSPENDED_MEMBER_ID,
      role: StoreRole.staff,
      permissions: [],
      status: MemberStatus.suspended,
    },
    {
      storeId: STORE_B_ID,
      userId: STORE_B_OWNER_ID,
      role: StoreRole.owner,
      permissions: ['*'],
      status: MemberStatus.active,
    },
    {
      storeId: SUSPENDED_STORE_ID,
      userId: OWNER_ID,
      role: StoreRole.owner,
      permissions: ['*'],
      status: MemberStatus.active,
    },
  ];

  const db = {
    maxProductsLimit: 25,
    categories: new Map<string, CategoryRow>(),
    products: new Map<string, ProductRow>(),
    variants: new Map<string, VariantRow>(),
    media: new Map<string, MediaRow>(),
    productCategories: [] as ProductCategoryRow[],
    inventoryItems: new Map<string, { id: string; storeId: string; variantId: string }>(),
    referencedVariantOrderIds: new Set<string>(),
    referencedVariantMovementIds: new Set<string>(),
    auditLogs: [] as Array<Record<string, unknown>>,
  };

  const reset = () => {
    db.maxProductsLimit = 25;
    db.categories.clear();
    db.products.clear();
    db.variants.clear();
    db.media.clear();
    db.productCategories = [];
    db.inventoryItems.clear();
    db.referencedVariantOrderIds.clear();
    db.referencedVariantMovementIds.clear();
    db.auditLogs = [];
  };

  const filterProducts = (where: Record<string, unknown> = {}): ProductRow[] => {
    return Array.from(db.products.values()).filter((p) => {
      if (where['storeId'] && p.storeId !== where['storeId']) return false;
      if (where['deletedAt'] === null && p.deletedAt !== null) return false;
      if (where['status'] && p.status !== where['status']) return false;
      const basePriceFilter = where['basePrice'] as
        { gte?: Prisma.Decimal; lte?: Prisma.Decimal } | undefined;
      if (basePriceFilter?.gte && p.basePrice.lessThan(basePriceFilter.gte)) return false;
      if (basePriceFilter?.lte && p.basePrice.greaterThan(basePriceFilter.lte)) return false;
      const pcFilter = where['productCategories'] as
        { some?: { categoryId?: string; storeId?: string } } | undefined;
      if (pcFilter?.some?.categoryId) {
        const hasCat = db.productCategories.some(
          (pc) => pc.productId === p.id && pc.categoryId === pcFilter.some!.categoryId,
        );
        if (!hasCat) return false;
      }
      if (Array.isArray(where['OR'])) {
        const searchTerms = where['OR'] as Array<Record<string, unknown>>;
        const matched = searchTerms.some((term) => {
          const titleContains = (term['title'] as { contains?: string } | undefined)?.contains;
          if (titleContains && p.title.toLowerCase().includes(titleContains.toLowerCase()))
            return true;
          const slugContains = (term['slug'] as { contains?: string } | undefined)?.contains;
          if (slugContains && p.slug.toLowerCase().includes(slugContains.toLowerCase()))
            return true;
          const prefixContains = (term['skuPrefix'] as { contains?: string } | undefined)?.contains;
          if (prefixContains && p.skuPrefix?.toLowerCase().includes(prefixContains.toLowerCase())) {
            return true;
          }
          const variantsTerm = term['variants'] as
            { some?: { sku?: { contains?: string } } } | undefined;
          const skuContains = variantsTerm?.some?.sku?.contains;
          if (skuContains) {
            return Array.from(db.variants.values()).some(
              (v) =>
                v.productId === p.id && v.sku.toLowerCase().includes(skuContains.toLowerCase()),
            );
          }
          return false;
        });
        if (!matched) return false;
      }
      return true;
    });
  };

  const hydrateProduct = (p: ProductRow) => {
    const productCategories = db.productCategories
      .filter((pc) => pc.productId === p.id)
      .map((pc) => ({
        category: db.categories.get(pc.categoryId)!,
      }))
      .filter((x) => Boolean(x.category));

    const variants = Array.from(db.variants.values())
      .filter((v) => v.productId === p.id)
      .sort(
        (a, b) =>
          Number(b.isDefault) - Number(a.isDefault) ||
          a.createdAt.getTime() - b.createdAt.getTime(),
      );

    const media = Array.from(db.media.values())
      .filter((m) => m.productId === p.id)
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder);

    return {
      ...p,
      productCategories,
      variants,
      media,
      _count: { variants: variants.length },
    };
  };

  const client: Record<string, unknown> = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
    },
    store: {
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) => {
        if (where.id) return stores.get(where.id) ?? null;
        return Array.from(stores.values()).find((s) => s.slug === where.slug) ?? null;
      },
    },
    storeMember: {
      findUnique: async ({
        where,
      }: {
        where: { storeId_userId: { storeId: string; userId: string } };
      }) => {
        const m = memberships.find(
          (item) =>
            item.storeId === where.storeId_userId.storeId &&
            item.userId === where.storeId_userId.userId,
        );
        if (!m) return null;
        const store = stores.get(m.storeId);
        return store ? { ...m, store } : null;
      },
    },
    subscription: {
      findFirst: async ({
        where,
      }: {
        where: { storeId: string; status: { in: SubscriptionStatus[] } };
      }) => ({
        plan: {
          entitlements: [
            { key: 'max_products', limitValue: db.maxProductsLimit, featureEnabled: true },
          ],
        },
        storeId: where.storeId,
      }),
    },
    category: {
      findUnique: async ({
        where,
      }: {
        where: { storeId_slug: { storeId: string; slug: string } };
      }) =>
        Array.from(db.categories.values()).find(
          (c) => c.storeId === where.storeId_slug.storeId && c.slug === where.storeId_slug.slug,
        ) ?? null,
      findFirst: async ({ where }: { where: { id: string; storeId: string } }) => {
        const found = db.categories.get(where.id);
        return found && found.storeId === where.storeId ? found : null;
      },
      findMany: async ({
        where,
        skip = 0,
        take,
      }: {
        where: Record<string, unknown>;
        skip?: number;
        take?: number;
      }) => {
        const list = Array.from(db.categories.values())
          .filter((c) => {
            if (where['storeId'] && c.storeId !== where['storeId']) return false;
            if (where['isActive'] !== undefined && c.isActive !== where['isActive']) return false;
            if (where['parentId'] !== undefined && c.parentId !== where['parentId']) return false;
            const idIn = (where['id'] as { in?: string[] } | undefined)?.in;
            if (idIn && !idIn.includes(c.id)) return false;
            if (Array.isArray(where['OR'])) {
              const matched = (where['OR'] as Array<Record<string, { contains?: string }>>).some(
                (clause) => {
                  const n = clause['name']?.contains;
                  const s = clause['slug']?.contains;
                  return Boolean(
                    (n && c.name.toLowerCase().includes(n.toLowerCase())) ||
                    (s && c.slug.toLowerCase().includes(s.toLowerCase())),
                  );
                },
              );
              if (!matched) return false;
            }
            return true;
          })
          .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
        return take !== undefined ? list.slice(skip, skip + take) : list;
      },
      count: async ({ where }: { where: Record<string, unknown> }) => {
        return Array.from(db.categories.values()).filter((c) => {
          if (where['storeId'] && c.storeId !== where['storeId']) return false;
          if (where['isActive'] !== undefined && c.isActive !== where['isActive']) return false;
          if (where['parentId'] !== undefined && c.parentId !== where['parentId']) return false;
          return true;
        }).length;
      },
      create: async ({ data }: { data: Omit<CategoryRow, 'id' | 'createdAt' | 'updatedAt'> }) => {
        const dup = Array.from(db.categories.values()).find(
          (c) => c.storeId === data.storeId && c.slug === data.slug,
        );
        if (dup) throw makeUniqueError('slug');
        const now = new Date();
        const row: CategoryRow = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
        db.categories.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<CategoryRow> }) => {
        const existing = db.categories.get(where.id);
        if (!existing) throw new Error('Category not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        db.categories.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const existing = db.categories.get(where.id);
        db.categories.delete(where.id);
        for (const cat of db.categories.values()) {
          if (cat.parentId === where.id) {
            db.categories.set(cat.id, { ...cat, parentId: null });
          }
        }
        db.productCategories = db.productCategories.filter((pc) => pc.categoryId !== where.id);
        return existing;
      },
    },
    product: {
      findUnique: async ({
        where,
      }: {
        where: { storeId_slug: { storeId: string; slug: string } };
      }) =>
        Array.from(db.products.values()).find(
          (p) => p.storeId === where.storeId_slug.storeId && p.slug === where.storeId_slug.slug,
        ) ?? null,
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const match = Array.from(db.products.values()).find((p) => {
          if (where['id'] && p.id !== where['id']) return false;
          if (where['storeId'] && p.storeId !== where['storeId']) return false;
          if (where['deletedAt'] === null && p.deletedAt !== null) return false;
          return true;
        });
        return match ? hydrateProduct(match) : null;
      },
      count: async ({ where }: { where: Record<string, unknown> }) => filterProducts(where).length,
      findMany: async ({
        where,
        skip = 0,
        take = 20,
      }: {
        where: Record<string, unknown>;
        skip?: number;
        take?: number;
      }) => {
        return filterProducts(where)
          .slice(skip, skip + take)
          .map(hydrateProduct);
      },
      create: async ({
        data,
      }: {
        data: Omit<ProductRow, 'id' | 'deletedAt' | 'createdAt' | 'updatedAt'>;
      }) => {
        const dup = Array.from(db.products.values()).find(
          (p) => p.storeId === data.storeId && p.slug === data.slug,
        );
        if (dup) throw makeUniqueError('slug');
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
        const existing = db.products.get(where.id);
        if (!existing) throw new Error('Product not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        db.products.set(where.id, updated);
        return updated;
      },
    },
    productCategory: {
      createMany: async ({
        data,
      }: {
        data: Array<{ storeId: string; productId: string; categoryId: string }>;
      }) => {
        for (const item of data) {
          db.productCategories.push({ ...item, createdAt: new Date() });
        }
        return { count: data.length };
      },
      deleteMany: async ({ where }: { where: { storeId: string; productId: string } }) => {
        const before = db.productCategories.length;
        db.productCategories = db.productCategories.filter(
          (pc) => !(pc.storeId === where.storeId && pc.productId === where.productId),
        );
        return { count: before - db.productCategories.length };
      },
    },
    productVariant: {
      findUnique: async ({ where }: { where: { storeId_sku: { storeId: string; sku: string } } }) =>
        Array.from(db.variants.values()).find(
          (v) => v.storeId === where.storeId_sku.storeId && v.sku === where.storeId_sku.sku,
        ) ?? null,
      findFirst: async ({
        where,
      }: {
        where: {
          id?: string | { not: string };
          storeId: string;
          productId: string;
          isActive?: boolean;
        };
      }) => {
        return (
          Array.from(db.variants.values()).find((v) => {
            if (v.storeId !== where.storeId || v.productId !== where.productId) return false;
            if (where.isActive !== undefined && v.isActive !== where.isActive) return false;
            if (typeof where.id === 'string' && v.id !== where.id) return false;
            if (typeof where.id === 'object' && where.id?.not && v.id === where.id.not)
              return false;
            return true;
          }) ?? null
        );
      },
      findMany: async ({ where }: { where: { storeId: string; productId: string } }) =>
        Array.from(db.variants.values())
          .filter((v) => v.storeId === where.storeId && v.productId === where.productId)
          .sort(
            (a, b) =>
              Number(b.isDefault) - Number(a.isDefault) ||
              a.createdAt.getTime() - b.createdAt.getTime(),
          ),
      count: async ({
        where,
      }: {
        where: { storeId: string; productId: string; isDefault?: boolean; isActive?: boolean };
      }) =>
        Array.from(db.variants.values()).filter(
          (v) =>
            v.storeId === where.storeId &&
            v.productId === where.productId &&
            (where.isDefault === undefined || v.isDefault === where.isDefault) &&
            (where.isActive === undefined || v.isActive === where.isActive),
        ).length,
      create: async ({ data }: { data: Omit<VariantRow, 'id' | 'createdAt' | 'updatedAt'> }) => {
        const dupSku = Array.from(db.variants.values()).find(
          (v) => v.storeId === data.storeId && v.sku === data.sku,
        );
        if (dupSku) throw makeUniqueError('sku');
        if (data.isDefault) {
          const dupDefault = Array.from(db.variants.values()).find(
            (v) => v.productId === data.productId && v.isDefault,
          );
          if (dupDefault) throw makeUniqueError('is_default');
        }
        const now = new Date();
        const row: VariantRow = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
        db.variants.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<VariantRow> }) => {
        const existing = db.variants.get(where.id);
        if (!existing) throw new Error('Variant not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        db.variants.set(where.id, updated);
        return updated;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { storeId: string; productId: string; isDefault?: boolean; id?: { not: string } };
        data: Partial<VariantRow>;
      }) => {
        let count = 0;
        for (const [id, v] of db.variants.entries()) {
          if (v.storeId !== where.storeId || v.productId !== where.productId) continue;
          if (where.isDefault !== undefined && v.isDefault !== where.isDefault) continue;
          if (where.id?.not && v.id === where.id.not) continue;
          db.variants.set(id, { ...v, ...data, updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const existing = db.variants.get(where.id);
        db.variants.delete(where.id);
        return existing;
      },
    },
    productMedia: {
      findFirst: async ({
        where,
      }: {
        where: { id?: string; storeId: string; productId: string; storagePath?: string };
      }) =>
        Array.from(db.media.values())
          .filter(
            (m) =>
              m.storeId === where.storeId &&
              m.productId === where.productId &&
              (!where.id || m.id === where.id) &&
              (!where.storagePath || m.storagePath === where.storagePath),
          )
          .sort(
            (a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime(),
          )[0] ?? null,
      findMany: async ({ where }: { where: { storeId: string; productId: string } }) =>
        Array.from(db.media.values())
          .filter((m) => m.storeId === where.storeId && m.productId === where.productId)
          .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder),
      count: async ({ where }: { where: { storeId: string; productId: string } }) =>
        Array.from(db.media.values()).filter(
          (m) => m.storeId === where.storeId && m.productId === where.productId,
        ).length,
      create: async ({ data }: { data: Omit<MediaRow, 'id' | 'createdAt' | 'updatedAt'> }) => {
        if (data.isPrimary) {
          const dupPrimary = Array.from(db.media.values()).find(
            (m) => m.productId === data.productId && m.isPrimary,
          );
          if (dupPrimary) throw makeUniqueError('is_primary');
        }
        const now = new Date();
        const row: MediaRow = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
        db.media.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<MediaRow> }) => {
        const existing = db.media.get(where.id);
        if (!existing) throw new Error('Media not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        db.media.set(where.id, updated);
        return updated;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { storeId: string; productId: string; isPrimary?: boolean; id?: { not: string } };
        data: Partial<MediaRow>;
      }) => {
        let count = 0;
        for (const [id, m] of db.media.entries()) {
          if (m.storeId !== where.storeId || m.productId !== where.productId) continue;
          if (where.isPrimary !== undefined && m.isPrimary !== where.isPrimary) continue;
          if (where.id?.not && m.id === where.id.not) continue;
          db.media.set(id, { ...m, ...data, updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const existing = db.media.get(where.id);
        db.media.delete(where.id);
        return existing;
      },
    },
    orderItem: {
      count: async ({ where }: { where: { variantId: string } }) =>
        db.referencedVariantOrderIds.has(where.variantId) ? 1 : 0,
    },
    inventoryMovement: {
      count: async ({ where }: { where: { inventoryItem: { variantId: string } } }) =>
        db.referencedVariantMovementIds.has(where.inventoryItem.variantId) ? 1 : 0,
    },
    stockReservation: {
      count: async () => 0,
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        db.auditLogs.push({ id: randomUUID(), ...data, createdAt: new Date() });
        return data;
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn(client),
  };

  return { client, db, reset };
}

describe('Module 4: Seller Catalog (Categories, Products, Variants, Media) E2E', () => {
  let app: INestApplication;
  const prismaMock = createCatalogPrisma();
  const removedStoragePaths: string[] = [];
  const signedUploadPaths: string[] = [];

  beforeAll(async () => {
    const supabaseStub = {
      verifyUserToken: async (token: string) => ({
        userId: token.replace('token-', ''),
        email: `${token}@storeside.dev`,
      }),
      createAdminClient: async () => ({
        storage: {
          from: () => ({
            createSignedUploadUrl: async (path: string) => {
              signedUploadPaths.push(path);
              return {
                data: {
                  signedUrl: `https://example.supabase.co/storage/v1/upload/sign/product-media/${path}?token=secret-upload-token`,
                  token: 'secret-upload-token',
                  path,
                },
                error: null,
              };
            },
            remove: async (paths: string[]) => {
              removedStoragePaths.push(...paths);
              return { data: [], error: null };
            },
          }),
        },
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validate: () =>
            validateEnv({
              NODE_ENV: 'test',
              SWAGGER_ENABLED: 'false',
              SUPABASE_URL: 'https://rappwdbklagqnnadytav.supabase.co',
            }),
        }),
        PrismaModule,
        AuditModule,
        SupabaseModule,
        CategoriesModule,
        ProductsModule,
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

  beforeEach(() => {
    prismaMock.reset();
    removedStoragePaths.length = 0;
    signedUploadPaths.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  it('enforces owner/manager-only category writes, tree view, cycle detection, and cross-tenant isolation', async () => {
    // Staff cannot create categories (matches categories_write_member RLS)
    const staffDeny = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/categories`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({ name: 'Drinkware', slug: 'drinkware' });
    expect(staffDeny.status).toBe(403);
    expect(staffDeny.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');

    // Manager creates parent category
    const parentRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/categories`)
      .set('Authorization', `Bearer token-${MANAGER_ID}`)
      .send({ name: 'Drinkware', slug: 'drinkware', sortOrder: 1 });
    expect(parentRes.status).toBe(201);
    const parentId = parentRes.body.data.id as string;

    // Owner creates child subcategory
    const childRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/categories`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ name: 'Mugs', slug: 'mugs', parentId, sortOrder: 2 });
    expect(childRes.status).toBe(201);
    const childId = childRes.body.data.id as string;

    // Staff can read category tree
    const treeRes = await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_A_ID}/categories?view=tree`)
      .set('Authorization', `Bearer token-${STAFF_ID}`);
    expect(treeRes.status).toBe(200);
    expect(treeRes.body.data).toHaveLength(1);
    expect(treeRes.body.data[0].children[0].id).toBe(childId);

    // Cycle detection: parent cannot move under child
    const cycleRes = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_A_ID}/categories/${parentId}`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ parentId: childId });
    expect(cycleRes.status).toBe(400);
    expect(cycleRes.body.error.code).toBe('INVALID_CATEGORY_HIERARCHY');

    // Store B owner cannot read or attach Store A category
    const crossTenantRes = await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_A_ID}/categories/${parentId}`)
      .set('Authorization', `Bearer token-${STORE_B_OWNER_ID}`);
    expect(crossTenantRes.status).toBe(403);

    // Suspended store blocks category mutation with STORE_SUSPENDED
    const suspendedRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${SUSPENDED_STORE_ID}/categories`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ name: 'Blocked', slug: 'blocked' });
    expect(suspendedRes.status).toBe(403);
    expect(suspendedRes.body.error.code).toBe('STORE_SUSPENDED');
  });

  it('creates products with exact Decimal string pricing, enforces max_products, and soft deletes', async () => {
    prismaMock.db.maxProductsLimit = 1;

    const catRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/categories`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ name: 'Ceramics', slug: 'ceramics' });
    const catId = catRes.body.data.id as string;

    // Staff can create a product and attaches initial default variant (no inventory_items auto-created)
    const prodRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({
        title: 'Stoneware Mug',
        slug: 'stoneware-mug',
        basePrice: '499',
        compareAtPrice: '599.5',
        status: 'active',
        categoryIds: [catId],
        defaultVariant: {
          sku: 'MUG-001',
          price: '499.00',
        },
      });
    expect(prodRes.status).toBe(201);
    expect(prodRes.body.data.basePrice).toBe('499.00');
    expect(prodRes.body.data.compareAtPrice).toBe('599.50');
    expect(prodRes.body.data.variants).toHaveLength(1);
    expect(prismaMock.db.inventoryItems.size).toBe(0);

    const productId = prodRes.body.data.id as string;

    // Plan limit enforced on second product
    const limitRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ title: 'Bowl', slug: 'bowl', basePrice: '350.00' });
    expect(limitRes.status).toBe(403);
    expect(limitRes.body.error.code).toBe('PLAN_LIMIT_EXCEEDED');

    // Soft delete product
    const delRes = await request(app.getHttpServer())
      .delete(`/api/v1/stores/${STORE_A_ID}/products/${productId}`)
      .set('Authorization', `Bearer token-${STAFF_ID}`);
    expect(delRes.status).toBe(200);

    // Deleted product is hidden from default GET and reserved slug stays taken
    const getDeleted = await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_A_ID}/products/${productId}`)
      .set('Authorization', `Bearer token-${STAFF_ID}`);
    expect(getDeleted.status).toBe(404);

    const reuseSlug = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ title: 'New Mug', slug: 'stoneware-mug', basePrice: '499.00' });
    expect(reuseSlug.status).toBe(409);
    expect(reuseSlug.body.error.code).toBe('SLUG_TAKEN');
  });

  it('manages variant SKUs per store, atomic default switching, and blocks deleting referenced variants', async () => {
    const prodA = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ title: 'Vase', slug: 'vase', basePrice: '799.00' });
    const productId = prodA.body.data.id as string;

    // Create first variant (auto-default)
    const v1 = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/variants`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({ title: 'Small', sku: 'VASE-SM', price: '799.00' });
    expect(v1.status).toBe(201);
    expect(v1.body.data.isDefault).toBe(true);
    const v1Id = v1.body.data.id as string;

    // Duplicate SKU in same store -> 409 SKU_TAKEN
    const dupSku = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/variants`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({ title: 'Small Dup', sku: 'VASE-SM', price: '799.00' });
    expect(dupSku.status).toBe(409);
    expect(dupSku.body.error.code).toBe('SKU_TAKEN');

    // Create second variant in Store A as default -> atomically switches default
    const v2 = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/variants`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({ title: 'Large', sku: 'VASE-LG', price: '999.00', isDefault: true });
    expect(v2.status).toBe(201);
    expect(v2.body.data.isDefault).toBe(true);
    const v2Id = v2.body.data.id as string;

    const listRes = await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_A_ID}/products/${productId}/variants`)
      .set('Authorization', `Bearer token-${STAFF_ID}`);
    const v1After = listRes.body.data.find((v: { id: string }) => v.id === v1Id);
    expect(v1After.isDefault).toBe(false);

    // Same SKU in Store B is allowed
    const prodB = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_B_ID}/products`)
      .set('Authorization', `Bearer token-${STORE_B_OWNER_ID}`)
      .send({
        title: 'Store B Notebook',
        slug: 'notebook',
        basePrice: '20.00',
        defaultVariant: { sku: 'VASE-SM', price: '20.00' },
      });
    expect(prodB.status).toBe(201);

    // Reference v2 in an order -> deletion blocked with 409 RESOURCE_IN_USE
    prismaMock.db.referencedVariantOrderIds.add(v2Id);
    const blockedDel = await request(app.getHttpServer())
      .delete(`/api/v1/stores/${STORE_A_ID}/products/${productId}/variants/${v2Id}`)
      .set('Authorization', `Bearer token-${OWNER_ID}`);
    expect(blockedDel.status).toBe(409);
    expect(blockedDel.body.error.code).toBe('RESOURCE_IN_USE');

    // Unreferenced v1 deletes cleanly
    const okDel = await request(app.getHttpServer())
      .delete(`/api/v1/stores/${STORE_A_ID}/products/${productId}/variants/${v1Id}`)
      .set('Authorization', `Bearer token-${OWNER_ID}`);
    expect(okDel.status).toBe(200);
  });

  it('validates storage paths/MIME/size, keeps tokens out of audit logs, handles BigInt, and cleans up Storage', async () => {
    const prodRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ title: 'Teapot', slug: 'teapot', basePrice: '1299.00' });
    const productId = prodRes.body.data.id as string;

    // Invalid MIME type rejected
    const badMime = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media/upload-url`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({ fileName: 'anim.gif', mimeType: 'image/gif', sizeBytes: 1024 });
    expect(badMime.status).toBe(400);

    // Request signed upload URL
    const signRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media/upload-url`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({ fileName: 'teapot-hero.webp', mimeType: 'image/webp', sizeBytes: 245760 });
    expect(signRes.status).toBe(201);
    const storagePath1 = signRes.body.data.storagePath as string;
    expect(storagePath1.startsWith(`stores/${STORE_A_ID}/products/${productId}/`)).toBe(true);

    // Ensure upload token never appears in audit logs
    const serializedAudits = JSON.stringify(prismaMock.db.auditLogs);
    expect(serializedAudits).not.toContain('secret-upload-token');

    // Cross-tenant storagePath rejected on registration
    const foreignPathRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({
        storagePath: `stores/${STORE_B_ID}/products/${productId}/stolen.webp`,
        mimeType: 'image/webp',
        sizeBytes: 245760,
      });
    expect(foreignPathRes.status).toBe(400);
    expect(foreignPathRes.body.error.code).toBe('INVALID_STORAGE_PATH');

    // MIME-to-extension mismatch rejected
    const extMismatch = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({
        storagePath: storagePath1,
        mimeType: 'image/png',
        sizeBytes: 245760,
      });
    expect(extMismatch.status).toBe(400);

    // Register first and second media items (BigInt sizeBytes serializes safely)
    const m1 = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({
        storagePath: storagePath1,
        altText: 'Side view',
        mimeType: 'image/webp',
        sizeBytes: 245760,
      });
    expect(m1.status).toBe(201);
    expect(m1.body.data.isPrimary).toBe(true);
    expect(m1.body.data.sizeBytes).toBe(245760);
    const m1Id = m1.body.data.id as string;

    // Duplicate storagePath registration rejected (409)
    const dupPath = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({
        storagePath: storagePath1,
        mimeType: 'image/webp',
        sizeBytes: 245760,
      });
    expect(dupPath.status).toBe(409);

    const m2 = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({
        storagePath: `stores/${STORE_A_ID}/products/${productId}/second.png`,
        altText: 'Top view',
        mimeType: 'image/png',
        sizeBytes: 102400,
        isPrimary: true,
      });
    expect(m2.status).toBe(201);
    expect(m2.body.data.isPrimary).toBe(true);
    const m2Id = m2.body.data.id as string;

    // Partial reorder list rejected (400)
    const partialReorder = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media/reorder`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({ mediaIds: [m2Id] });
    expect(partialReorder.status).toBe(400);

    // Reorder media items
    const reorderRes = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media/reorder`)
      .set('Authorization', `Bearer token-${STAFF_ID}`)
      .send({ mediaIds: [m2Id, m1Id] });
    expect(reorderRes.status).toBe(200);
    expect(reorderRes.body.data[0].id).toBe(m2Id);

    // Delete primary media item -> promotes m1 back to primary & calls Storage remove()
    const delMediaRes = await request(app.getHttpServer())
      .delete(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media/${m2Id}`)
      .set('Authorization', `Bearer token-${STAFF_ID}`);
    expect(delMediaRes.status).toBe(200);
    expect(removedStoragePaths).toContain(`stores/${STORE_A_ID}/products/${productId}/second.png`);

    const listAfterDel = await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media`)
      .set('Authorization', `Bearer token-${STAFF_ID}`);
    expect(listAfterDel.body.data).toHaveLength(1);
    expect(listAfterDel.body.data[0].isPrimary).toBe(true);

    // Anonymous, suspended member, cross-tenant, and suspended-store calls must never invoke service-role Storage ops
    const signedCallsBeforeGuards = signedUploadPaths.length;
    const removedCallsBeforeGuards = removedStoragePaths.length;

    // Anonymous media listing and upload URL request are rejected (401)
    const anonList = await request(app.getHttpServer()).get(
      `/api/v1/stores/${STORE_A_ID}/products/${productId}/media`,
    );
    expect(anonList.status).toBe(401);

    const anonUpload = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media/upload-url`)
      .send({ fileName: 'unauth.webp', mimeType: 'image/webp', sizeBytes: 1024 });
    expect(anonUpload.status).toBe(401);

    // Suspended member cannot upload or delete media (403)
    const suspendedMemberUpload = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media/upload-url`)
      .set('Authorization', `Bearer token-${SUSPENDED_MEMBER_ID}`)
      .send({ fileName: 'deny.webp', mimeType: 'image/webp', sizeBytes: 1024 });
    expect(suspendedMemberUpload.status).toBe(403);

    // Cross-tenant upload and deletion are denied (403)
    const crossTenantUpload = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media/upload-url`)
      .set('Authorization', `Bearer token-${STORE_B_OWNER_ID}`)
      .send({ fileName: 'cross.webp', mimeType: 'image/webp', sizeBytes: 1024 });
    expect(crossTenantUpload.status).toBe(403);

    const crossTenantDel = await request(app.getHttpServer())
      .delete(`/api/v1/stores/${STORE_A_ID}/products/${productId}/media/${m1Id}`)
      .set('Authorization', `Bearer token-${STORE_B_OWNER_ID}`);
    expect(crossTenantDel.status).toBe(403);

    // Suspended store blocks media upload URL creation (403 STORE_SUSPENDED)
    const suspendedStoreProd = await request(app.getHttpServer())
      .post(`/api/v1/stores/${SUSPENDED_STORE_ID}/products/${productId}/media/upload-url`)
      .set('Authorization', `Bearer token-${OWNER_ID}`)
      .send({ fileName: 'paused.webp', mimeType: 'image/webp', sizeBytes: 1024 });
    expect(suspendedStoreProd.status).toBe(403);
    expect(suspendedStoreProd.body.error.code).toBe('STORE_SUSPENDED');

    expect(signedUploadPaths.length).toBe(signedCallsBeforeGuards);
    expect(removedStoragePaths.length).toBe(removedCallsBeforeGuards);
  });
});
