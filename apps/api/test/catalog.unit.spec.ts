import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { InventoryMovementReason, ProductStatus, SubscriptionStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { SupabaseService } from '../src/modules/supabase/supabase.service';

const STORE_ID = '40000000-0000-4000-8000-000000000001';
const PRODUCT_ID = '60000000-0000-4000-8000-000000000001';
const VARIANT_ID = '70000000-0000-4000-8000-000000000001';
const ACTOR_ID = '30000000-0000-4000-8000-000000000001';

function createSupabaseStub() {
  return {
    getPublicProductMediaUrl: (path: string) =>
      `https://test.supabase.co/storage/v1/object/public/product-media/${path}`,
    createSignedProductMediaUpload: vi.fn().mockImplementation(async (storagePath: string) => ({
      signedUrl: `https://test.supabase.co/storage/v1/upload/sign/product-media/${storagePath}?token=tok`,
      token: 'tok',
      path: storagePath,
      publicUrl: `https://test.supabase.co/storage/v1/object/public/product-media/${storagePath}`,
    })),
    removeProductMediaObject: vi.fn().mockResolvedValue(undefined),
  } as unknown as SupabaseService;
}

describe('Phase 2 Unit Tests: CatalogService', () => {
  it('rejects storefront queries where minPrice exceeds maxPrice', async () => {
    const service = new CatalogService(
      {} as PrismaService,
      new AuditService({} as PrismaService),
      createSupabaseStub(),
    );

    await expect(
      service.listStorefrontProducts({
        page: 1,
        limit: 12,
        sortOrder: 'desc' as never,
        minPrice: 500,
        maxPrice: 100,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects inventory adjustments that would make stock negative or below reserved', async () => {
    const txClient = {
      product: {
        findFirst: vi.fn().mockResolvedValue({ id: PRODUCT_ID }),
      },
      productVariant: {
        findFirst: vi.fn().mockResolvedValue({
          id: VARIANT_ID,
          productId: PRODUCT_ID,
          storeId: STORE_ID,
          inventoryItem: {
            id: 'inv-1',
            variantId: VARIANT_ID,
            onHand: 5,
            reserved: 3,
            lowStockThreshold: 2,
            trackInventory: true,
            updatedAt: new Date(),
          },
        }),
      },
    };
    const mockPrisma = {
      $transaction: vi.fn(async (cb: (tx: typeof txClient) => Promise<unknown>) => cb(txClient)),
    } as unknown as PrismaService;

    const service = new CatalogService(
      mockPrisma,
      new AuditService(mockPrisma),
      createSupabaseStub(),
    );

    await expect(
      service.adjustVariantInventory(
        STORE_ID,
        PRODUCT_ID,
        VARIANT_ID,
        ACTOR_ID,
        { delta: -6, reason: InventoryMovementReason.adjustment },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toMatchObject({
      response: { code: 'INVALID_INVENTORY_ADJUSTMENT' },
    });

    await expect(
      service.adjustVariantInventory(
        STORE_ID,
        PRODUCT_ID,
        VARIANT_ID,
        ACTOR_ID,
        { delta: -3, reason: InventoryMovementReason.adjustment },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toMatchObject({
      response: { code: 'INVALID_INVENTORY_ADJUSTMENT' },
    });
  });

  it('enforces max_products subscription entitlement when creating products', async () => {
    const txClient = {
      subscription: {
        findFirst: vi.fn().mockResolvedValue({
          status: SubscriptionStatus.active,
          plan: {
            entitlements: [{ key: 'max_products', limitValue: 25, featureEnabled: true }],
          },
        }),
      },
      product: {
        count: vi.fn().mockResolvedValue(25),
      },
    };
    const mockPrisma = {
      $transaction: vi.fn(async (cb: (tx: typeof txClient) => Promise<unknown>) => cb(txClient)),
    } as unknown as PrismaService;

    const service = new CatalogService(
      mockPrisma,
      new AuditService(mockPrisma),
      createSupabaseStub(),
    );

    await expect(
      service.createProduct(
        STORE_ID,
        ACTOR_ID,
        {
          title: 'Overflow Product',
          slug: 'overflow-product',
          basePrice: 1200,
          status: ProductStatus.draft,
        },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects product media registration when storagePath escapes store/product scope', async () => {
    const service = new CatalogService(
      {} as PrismaService,
      new AuditService({} as PrismaService),
      createSupabaseStub(),
    );

    await expect(
      service.registerProductMedia(
        STORE_ID,
        PRODUCT_ID,
        ACTOR_ID,
        {
          storagePath: `stores/other-store/products/${PRODUCT_ID}/evil.jpg`,
          mimeType: 'image/jpeg',
          sizeBytes: 1024,
        },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.registerProductMedia(
        STORE_ID,
        PRODUCT_ID,
        ACTOR_ID,
        {
          storagePath: `stores/${STORE_ID}/products/${PRODUCT_ID}/../escape.jpg`,
          mimeType: 'image/jpeg',
          sizeBytes: 1024,
        },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('acquires a FOR UPDATE row lock and re-reads inventory before applying adjustments', async () => {
    const queryRawUnsafe = vi.fn().mockResolvedValue([{ id: 'inv-1' }]);
    const findUnique = vi.fn().mockResolvedValue({
      id: 'inv-1',
      variantId: VARIANT_ID,
      onHand: 4,
      reserved: 3,
      lowStockThreshold: 2,
      trackInventory: true,
      updatedAt: new Date(),
    });
    const update = vi.fn();

    const txClient = {
      $queryRawUnsafe: queryRawUnsafe,
      product: {
        findFirst: vi.fn().mockResolvedValue({ id: PRODUCT_ID }),
      },
      productVariant: {
        findFirst: vi.fn().mockResolvedValue({
          id: VARIANT_ID,
          productId: PRODUCT_ID,
          storeId: STORE_ID,
          // Stale snapshot read before FOR UPDATE (onHand: 10) vs locked row (onHand: 4, reserved: 3)
          inventoryItem: {
            id: 'inv-1',
            variantId: VARIANT_ID,
            onHand: 10,
            reserved: 3,
            lowStockThreshold: 2,
            trackInventory: true,
            updatedAt: new Date(),
          },
        }),
      },
      inventoryItem: {
        findUnique,
        update,
      },
    };
    const mockPrisma = {
      $transaction: vi.fn(async (cb: (tx: typeof txClient) => Promise<unknown>) => cb(txClient)),
    } as unknown as PrismaService;

    const service = new CatalogService(
      mockPrisma,
      new AuditService(mockPrisma),
      createSupabaseStub(),
    );

    await expect(
      service.adjustVariantInventory(
        STORE_ID,
        PRODUCT_ID,
        VARIANT_ID,
        ACTOR_ID,
        { delta: -2, reason: InventoryMovementReason.adjustment },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toMatchObject({
      response: { code: 'INVALID_INVENTORY_ADJUSTMENT' },
    });

    expect(queryRawUnsafe).toHaveBeenCalledWith(
      'SELECT id FROM public.inventory_items WHERE variant_id = $1::uuid FOR UPDATE',
      VARIANT_ID,
    );
    expect(findUnique).toHaveBeenCalledWith({ where: { variantId: VARIANT_ID } });
    expect(update).not.toHaveBeenCalled();
  });
});
