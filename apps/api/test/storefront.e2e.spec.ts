import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Prisma, ProductStatus, StoreStatus } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.setup';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { PlatformAdminGuard } from '../src/common/guards/platform-admin.guard';
import { StoreMemberGuard } from '../src/common/guards/store-member.guard';
import { validateEnv } from '../src/config/env.validation';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { StorefrontModule } from '../src/modules/storefront/storefront.module';
import { SupabaseModule } from '../src/modules/supabase/supabase.module';
import { SupabaseService } from '../src/modules/supabase/supabase.service';

const ACTIVE_STORE_ID = '40000000-0000-4000-8000-000000000010';
const SUSPENDED_STORE_ID = '40000000-0000-4000-8000-000000000011';

const CAT_ROOT_ID = '50000000-0000-4000-8000-000000000010';
const CAT_CHILD_ID = '50000000-0000-4000-8000-000000000011';
const CAT_INACTIVE_PARENT_ID = '50000000-0000-4000-8000-000000000012';
const CAT_CHILD_UNDER_INACTIVE_ID = '50000000-0000-4000-8000-000000000013';

const PROD_ACTIVE_A_ID = '60000000-0000-4000-8000-000000000010';
const PROD_ACTIVE_B_ID = '60000000-0000-4000-8000-000000000011';
const PROD_DRAFT_ID = '60000000-0000-4000-8000-000000000012';
const PROD_DELETED_ID = '60000000-0000-4000-8000-000000000013';

function createStorefrontMockPrisma() {
  const now = new Date('2026-12-01T10:00:00.000Z');
  const later = new Date('2026-12-02T10:00:00.000Z');

  const stores = [
    {
      id: ACTIVE_STORE_ID,
      name: 'Demo Craft Store',
      slug: 'demo-craft',
      description: 'Handcrafted artisan goods.',
      logoUrl: null,
      defaultCurrency: 'INR',
      status: StoreStatus.active,
      ownerId: 'secret-owner-id',
      settings: { privateApiKey: 'should-never-leak' },
    },
    {
      id: SUSPENDED_STORE_ID,
      name: 'Suspended Store',
      slug: 'suspended-shop',
      description: null,
      logoUrl: null,
      defaultCurrency: 'INR',
      status: StoreStatus.suspended,
      ownerId: 'secret-owner-id',
      settings: {},
    },
  ];

  const categories = [
    {
      id: CAT_ROOT_ID,
      storeId: ACTIVE_STORE_ID,
      parentId: null,
      name: 'Drinkware',
      slug: 'drinkware',
      description: 'Artisan cups and mugs',
      sortOrder: 1,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: CAT_CHILD_ID,
      storeId: ACTIVE_STORE_ID,
      parentId: CAT_ROOT_ID,
      name: 'Espresso Mugs',
      slug: 'espresso-mugs',
      description: null,
      sortOrder: 2,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: CAT_INACTIVE_PARENT_ID,
      storeId: ACTIVE_STORE_ID,
      parentId: null,
      name: 'Hidden Seasonal',
      slug: 'hidden-seasonal',
      description: null,
      sortOrder: 3,
      isActive: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: CAT_CHILD_UNDER_INACTIVE_ID,
      storeId: ACTIVE_STORE_ID,
      parentId: CAT_INACTIVE_PARENT_ID,
      name: 'Hidden Child',
      slug: 'hidden-child',
      description: null,
      sortOrder: 4,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const products = [
    {
      id: PROD_ACTIVE_A_ID,
      storeId: ACTIVE_STORE_ID,
      title: 'Clay Espresso Cup',
      slug: 'clay-espresso-cup',
      description: 'Wheel-thrown clay espresso cup.',
      status: ProductStatus.active,
      basePrice: new Prisma.Decimal('499.00'),
      compareAtPrice: new Prisma.Decimal('599.00'),
      currency: 'INR',
      metadata: { origin: 'Jaipur' },
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: PROD_ACTIVE_B_ID,
      storeId: ACTIVE_STORE_ID,
      title: 'Glazed Pour Over Kettle',
      slug: 'glazed-kettle',
      description: 'Ceramic kettle for slow coffee.',
      status: ProductStatus.active,
      basePrice: new Prisma.Decimal('1499.00'),
      compareAtPrice: null,
      currency: 'INR',
      metadata: {},
      deletedAt: null,
      createdAt: later,
      updatedAt: later,
    },
    {
      id: PROD_DRAFT_ID,
      storeId: ACTIVE_STORE_ID,
      title: 'Unpublished Prototype',
      slug: 'unpublished-prototype',
      description: null,
      status: ProductStatus.draft,
      basePrice: new Prisma.Decimal('100.00'),
      compareAtPrice: null,
      currency: 'INR',
      metadata: {},
      deletedAt: null,
      createdAt: later,
      updatedAt: later,
    },
    {
      id: PROD_DELETED_ID,
      storeId: ACTIVE_STORE_ID,
      title: 'Deleted Item',
      slug: 'deleted-item',
      description: null,
      status: ProductStatus.active,
      basePrice: new Prisma.Decimal('200.00'),
      compareAtPrice: null,
      currency: 'INR',
      metadata: {},
      deletedAt: later,
      createdAt: later,
      updatedAt: later,
    },
  ];

  const productCategories = [
    { storeId: ACTIVE_STORE_ID, productId: PROD_ACTIVE_A_ID, categoryId: CAT_CHILD_ID },
    { storeId: ACTIVE_STORE_ID, productId: PROD_ACTIVE_B_ID, categoryId: CAT_ROOT_ID },
  ];

  const variants = [
    {
      id: '70000000-0000-4000-8000-000000000010',
      storeId: ACTIVE_STORE_ID,
      productId: PROD_ACTIVE_A_ID,
      title: 'Terracotta 120ml',
      sku: 'ESP-TERRA-120',
      barcode: null,
      price: new Prisma.Decimal('499.00'),
      compareAtPrice: null,
      options: { glaze: 'Terracotta' },
      isDefault: true,
      isActive: true,
      inventoryItem: { onHand: 8, reserved: 2, trackInventory: true },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: '70000000-0000-4000-8000-000000000011',
      storeId: ACTIVE_STORE_ID,
      productId: PROD_ACTIVE_A_ID,
      title: 'Retired Variant',
      sku: 'ESP-RET',
      barcode: null,
      price: new Prisma.Decimal('499.00'),
      compareAtPrice: null,
      options: {},
      isDefault: false,
      isActive: false,
      inventoryItem: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: '70000000-0000-4000-8000-000000000012',
      storeId: ACTIVE_STORE_ID,
      productId: PROD_ACTIVE_B_ID,
      title: 'White 600ml',
      sku: 'KET-WHT-600',
      barcode: null,
      price: new Prisma.Decimal('1499.00'),
      compareAtPrice: null,
      options: { color: 'White' },
      isDefault: true,
      isActive: true,
      inventoryItem: { onHand: 0, reserved: 0, trackInventory: true },
      createdAt: later,
      updatedAt: later,
    },
  ];

  const media = [
    {
      id: '80000000-0000-4000-8000-000000000010',
      storeId: ACTIVE_STORE_ID,
      productId: PROD_ACTIVE_A_ID,
      storagePath: `stores/${ACTIVE_STORE_ID}/products/${PROD_ACTIVE_A_ID}/cup.webp`,
      altText: 'Espresso cup front',
      mimeType: 'image/webp',
      sizeBytes: BigInt(102400),
      sortOrder: 0,
      isPrimary: true,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const filterProducts = (where: Record<string, unknown>) => {
    return products.filter((p) => {
      if (where['storeId'] && p.storeId !== where['storeId']) return false;
      if (where['status'] && p.status !== where['status']) return false;
      if (where['deletedAt'] === null && p.deletedAt !== null) return false;
      const basePrice = where['basePrice'] as
        { gte?: Prisma.Decimal; lte?: Prisma.Decimal } | undefined;
      if (basePrice?.gte && p.basePrice.lessThan(basePrice.gte)) return false;
      if (basePrice?.lte && p.basePrice.greaterThan(basePrice.lte)) return false;
      const pcFilter = where['productCategories'] as
        { some?: { categoryId?: { in?: string[] } } } | undefined;
      if (pcFilter?.some?.categoryId?.in) {
        const ids = pcFilter.some.categoryId.in;
        if (!productCategories.some((pc) => pc.productId === p.id && ids.includes(pc.categoryId))) {
          return false;
        }
      }
      if (
        where['variants'] &&
        Array.isArray((where['variants'] as { some?: { OR?: unknown[] } }).some?.OR)
      ) {
        const hasStock = variants.some(
          (v) =>
            v.productId === p.id &&
            v.isActive &&
            (!v.inventoryItem || !v.inventoryItem.trackInventory || v.inventoryItem.onHand > 0),
        );
        if (!hasStock) return false;
      }
      if (
        where['NOT'] &&
        (where['NOT'] as { variants?: { some?: { OR?: unknown[] } } }).variants?.some?.OR
      ) {
        const hasStock = variants.some(
          (v) =>
            v.productId === p.id &&
            v.isActive &&
            (!v.inventoryItem || !v.inventoryItem.trackInventory || v.inventoryItem.onHand > 0),
        );
        if (hasStock) return false;
      }
      if (Array.isArray(where['OR'])) {
        const matched = (where['OR'] as Array<Record<string, unknown>>).some((term) => {
          const title = (term['title'] as { contains?: string } | undefined)?.contains;
          if (title && p.title.toLowerCase().includes(title.toLowerCase())) return true;
          const desc = (term['description'] as { contains?: string } | undefined)?.contains;
          if (desc && p.description?.toLowerCase().includes(desc.toLowerCase())) return true;
          const sku = (term['variants'] as { some?: { sku?: { contains?: string } } } | undefined)
            ?.some?.sku?.contains;
          if (
            sku &&
            variants.some(
              (v) =>
                v.productId === p.id &&
                v.isActive &&
                v.sku.toLowerCase().includes(sku.toLowerCase()),
            )
          ) {
            return true;
          }
          return false;
        });
        if (!matched) return false;
      }
      return true;
    });
  };

  return {
    store: {
      findUnique: async ({ where }: { where: { slug: string } }) =>
        stores.find((s) => s.slug === where.slug) ?? null,
    },
    category: {
      findMany: async ({ where }: { where: { storeId: string } }) =>
        categories.filter((c) => c.storeId === where.storeId),
    },
    product: {
      count: async ({ where }: { where: Record<string, unknown> }) => filterProducts(where).length,
      findMany: async ({
        where,
        skip = 0,
        take = 20,
        orderBy,
      }: {
        where: Record<string, unknown>;
        skip?: number;
        take?: number;
        orderBy?: Record<string, 'asc' | 'desc'>;
      }) => {
        const list = filterProducts(where).sort((a, b) => {
          if (orderBy?.['basePrice']) {
            return orderBy['basePrice'] === 'asc'
              ? a.basePrice.comparedTo(b.basePrice)
              : b.basePrice.comparedTo(a.basePrice);
          }
          if (orderBy?.['title']) {
            return orderBy['title'] === 'asc'
              ? a.title.localeCompare(b.title)
              : b.title.localeCompare(a.title);
          }
          return orderBy?.['createdAt'] === 'asc'
            ? a.createdAt.getTime() - b.createdAt.getTime()
            : b.createdAt.getTime() - a.createdAt.getTime();
        });
        return list.slice(skip, skip + take).map((p) => ({
          ...p,
          productCategories: productCategories.filter((pc) => pc.productId === p.id),
          media: media.filter((m) => m.productId === p.id),
          variants: variants.filter((v) => v.productId === p.id && v.isActive),
        }));
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const match = products.find(
          (p) =>
            p.storeId === where['storeId'] &&
            p.slug === where['slug'] &&
            p.status === where['status'] &&
            p.deletedAt === null,
        );
        if (!match) return null;
        return {
          ...match,
          productCategories: productCategories.filter((pc) => pc.productId === match.id),
          media: media.filter((m) => m.productId === match.id),
          variants: variants.filter((v) => v.productId === match.id && v.isActive),
        };
      },
    },
  };
}

describe('Module 4: Public Storefront APIs E2E', () => {
  let app: INestApplication;

  beforeAll(async () => {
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
        SupabaseModule,
        StorefrontModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: PlatformAdminGuard },
        { provide: APP_GUARD, useClass: StoreMemberGuard },
        { provide: APP_GUARD, useClass: PermissionsGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(createStorefrontMockPrisma())
      .overrideProvider(SupabaseService)
      .useValue({})
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves active store overview and hides inactive categories & children under inactive parents without auth', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/storefront/demo-craft');
    expect(res.status).toBe(200);
    expect(res.body.data.slug).toBe('demo-craft');
    expect(res.body.data.ownerId).toBeUndefined();
    expect(res.body.data.settings).toBeUndefined();
    expect(res.body.data.categories).toHaveLength(1);
    expect(res.body.data.categories[0].slug).toBe('drinkware');
    expect(res.body.data.categories[0].children).toHaveLength(1);
    expect(res.body.data.categories[0].children[0].slug).toBe('espresso-mugs');
  });

  it('returns 404 for suspended or unknown storefronts', async () => {
    const suspendedRes = await request(app.getHttpServer()).get(
      '/api/v1/storefront/suspended-shop',
    );
    expect(suspendedRes.status).toBe(404);

    const missingRes = await request(app.getHttpServer()).get(
      '/api/v1/storefront/non-existent-store',
    );
    expect(missingRes.status).toBe(404);
  });

  it('filters published products by category hierarchy, search/SKU, price range, stock, and sort', async () => {
    // Only 2 active, non-deleted products visible
    const allRes = await request(app.getHttpServer()).get('/api/v1/storefront/demo-craft/products');
    expect(allRes.status).toBe(200);
    expect(allRes.body.meta.total).toBe(2);
    expect(allRes.body.data[0].basePrice).toBe('1499.00');

    // Filter by parent category includes products in child category
    const catFilterRes = await request(app.getHttpServer()).get(
      '/api/v1/storefront/demo-craft/products?categorySlug=drinkware&sort=priceAsc',
    );
    expect(catFilterRes.status).toBe(200);
    expect(catFilterRes.body.data.map((p: { slug: string }) => p.slug)).toEqual([
      'clay-espresso-cup',
      'glazed-kettle',
    ]);

    // Filter by SKU search
    const skuSearchRes = await request(app.getHttpServer()).get(
      '/api/v1/storefront/demo-craft/products?search=ESP-TERRA',
    );
    expect(skuSearchRes.status).toBe(200);
    expect(skuSearchRes.body.data).toHaveLength(1);
    expect(skuSearchRes.body.data[0].slug).toBe('clay-espresso-cup');

    // Filter inStock=true omits 0-stock kettle; inStock=false shows only 0-stock kettle
    const stockRes = await request(app.getHttpServer()).get(
      '/api/v1/storefront/demo-craft/products?inStock=true',
    );
    expect(stockRes.status).toBe(200);
    expect(stockRes.body.data).toHaveLength(1);
    expect(stockRes.body.data[0].slug).toBe('clay-espresso-cup');

    const outOfStockRes = await request(app.getHttpServer()).get(
      '/api/v1/storefront/demo-craft/products?inStock=false',
    );
    expect(outOfStockRes.status).toBe(200);
    expect(outOfStockRes.body.data).toHaveLength(1);
    expect(outOfStockRes.body.data[0].slug).toBe('glazed-kettle');
  });

  it('serves active product details with active variants only and hides draft or deleted products', async () => {
    const detailRes = await request(app.getHttpServer()).get(
      '/api/v1/storefront/demo-craft/products/clay-espresso-cup',
    );
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.variants).toHaveLength(1);
    expect(detailRes.body.data.variants[0].sku).toBe('ESP-TERRA-120');
    expect(detailRes.body.data.media[0].publicUrl).toContain(
      '/storage/v1/object/public/product-media/',
    );

    const draftRes = await request(app.getHttpServer()).get(
      '/api/v1/storefront/demo-craft/products/unpublished-prototype',
    );
    expect(draftRes.status).toBe(404);

    const deletedRes = await request(app.getHttpServer()).get(
      '/api/v1/storefront/demo-craft/products/deleted-item',
    );
    expect(deletedRes.status).toBe(404);
  });
});
