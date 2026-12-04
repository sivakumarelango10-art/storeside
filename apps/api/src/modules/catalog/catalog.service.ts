import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  InventoryMovementReason,
  Prisma,
  ProductStatus,
  StoreStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { ERROR_CODES } from '../../common/constants/error-codes';
import {
  buildPaginationMeta,
  PaginationMeta,
  SortOrder,
} from '../../common/dto/pagination-query.dto';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PRODUCT_MEDIA_BUCKET, SupabaseService } from '../supabase/supabase.service';
import {
  buildPublicCategoryTree,
  computeProductAggregateStock,
  mapInventoryItem,
  mapMediaItem,
  mapMerchantCategory,
  mapMerchantProduct,
  mapMerchantVariant,
  mapPublicStore,
  mapStorefrontProductDetail,
  mapStorefrontProductSummary,
  RawProductRecord,
} from './catalog.mapper';
import type {
  MediaUploadUrlResponseDto,
  MerchantCategoryDto,
  MerchantInventoryDto,
  MerchantProductSummaryDto,
  MerchantVariantDto,
  PublicCategorySummaryDto,
  PublicProductMediaDto,
  PublicStoreSummaryDto,
  StorefrontProductDetailDto,
  StorefrontProductSummaryDto,
  StorefrontStoreDetailResponseDto,
} from './dto/catalog-response.dto';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/merchant-category.dto';
import {
  CreateProductDto,
  ListMerchantProductsQueryDto,
  UpdateProductDto,
} from './dto/merchant-product.dto';
import {
  ALLOWED_PRODUCT_MEDIA_MIME_TYPES,
  CreateMediaUploadUrlDto,
  MAX_PRODUCT_MEDIA_SIZE_BYTES,
  RegisterProductMediaDto,
  UpdateProductMediaDto,
} from './dto/product-media.dto';
import {
  GetStorefrontProductQueryDto,
  ListStorefrontCategoriesQueryDto,
  ListStorefrontProductsQueryDto,
  ListStorefrontStoresQueryDto,
} from './dto/storefront-query.dto';
import {
  AdjustInventoryDto,
  CreateVariantDto,
  UpdateInventorySettingsDto,
  UpdateVariantDto,
} from './dto/variant-inventory.dto';

const ALLOWED_MERCHANT_SORT_FIELDS = new Set(['createdAt', 'updatedAt', 'title', 'basePrice']);
const ALLOWED_STOREFRONT_SORT_FIELDS = new Set(['createdAt', 'basePrice', 'title']);
const ALLOWED_STORE_SORT_FIELDS = new Set(['createdAt', 'name']);

const MIME_TO_EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function isUniqueConstraintError(error: unknown, constraintHint?: string): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }
  if ((error as { code?: unknown }).code !== 'P2002') {
    return false;
  }
  if (!constraintHint) {
    return true;
  }
  const target = (error as { meta?: { target?: unknown } }).meta?.target;
  if (Array.isArray(target)) {
    return target.some((item) => String(item).includes(constraintHint));
  }
  if (typeof target === 'string') {
    return target.includes(constraintHint);
  }
  return true;
}

const PUBLIC_PRODUCT_INCLUDE = {
  store: {
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      logoUrl: true,
      defaultCurrency: true,
    },
  },
  productCategories: {
    include: {
      category: {
        select: {
          id: true,
          name: true,
          slug: true,
          isActive: true,
        },
      },
    },
  },
  media: {
    orderBy: [
      { isPrimary: 'desc' as const },
      { sortOrder: 'asc' as const },
      { createdAt: 'asc' as const },
    ],
  },
  variants: {
    where: { isActive: true },
    orderBy: [{ isDefault: 'desc' as const }, { createdAt: 'asc' as const }],
    include: {
      inventoryItem: true,
    },
  },
};

const MERCHANT_PRODUCT_INCLUDE = {
  productCategories: {
    include: {
      category: {
        select: {
          id: true,
          name: true,
          slug: true,
          isActive: true,
        },
      },
    },
  },
  media: {
    orderBy: [
      { isPrimary: 'desc' as const },
      { sortOrder: 'asc' as const },
      { createdAt: 'asc' as const },
    ],
  },
  variants: {
    orderBy: [{ isDefault: 'desc' as const }, { createdAt: 'asc' as const }],
    include: {
      inventoryItem: true,
    },
  },
};

/**
 * Provides public storefront discovery queries and tenant-isolated merchant catalog operations.
 */
@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly supabaseService: SupabaseService,
  ) {}

  private resolveMediaUrl = (storagePath: string): string => {
    return this.supabaseService.getPublicProductMediaUrl(storagePath);
  };

  // ==========================================================================
  // Public Storefront Queries (published products & active stores only)
  // ==========================================================================

  async listStorefrontProducts(
    query: ListStorefrontProductsQueryDto,
  ): Promise<{ items: StorefrontProductSummaryDto[]; meta: PaginationMeta }> {
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [{ field: 'minPrice', issue: 'minPrice cannot exceed maxPrice' }],
      });
    }

    const storeFilter: Prisma.StoreWhereInput = {
      status: StoreStatus.active,
      ...(query.storeSlug ? { slug: query.storeSlug } : {}),
    };

    const categoryFilter: Prisma.CategoryWhereInput = {
      isActive: true,
      ...(query.categoryId ? { id: query.categoryId } : {}),
      ...(query.categorySlug ? { slug: query.categorySlug } : {}),
    };

    const priceFilter: Prisma.DecimalFilter<'Product'> = {};
    if (query.minPrice !== undefined) priceFilter.gte = query.minPrice;
    if (query.maxPrice !== undefined) priceFilter.lte = query.maxPrice;

    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.active,
      deletedAt: null,
      store: storeFilter,
      ...(query.storeId ? { storeId: query.storeId } : {}),
      ...(query.categoryId || query.categorySlug
        ? { productCategories: { some: { category: categoryFilter } } }
        : {}),
      ...(query.minPrice !== undefined || query.maxPrice !== undefined
        ? { basePrice: priceFilter }
        : {}),
      ...(query.q
        ? {
            OR: [
              { title: { contains: query.q, mode: 'insensitive' } },
              { description: { contains: query.q, mode: 'insensitive' } },
              { store: { name: { contains: query.q, mode: 'insensitive' } } },
              {
                variants: {
                  some: { isActive: true, sku: { contains: query.q, mode: 'insensitive' } },
                },
              },
            ],
          }
        : {}),
    };

    const orderBy = this.buildStorefrontProductOrderBy(query);
    const skip = (query.page - 1) * query.limit;

    if (query.inStock !== undefined) {
      const allMatches = await this.prisma.product.findMany({
        where,
        orderBy,
        include: PUBLIC_PRODUCT_INCLUDE,
      });

      const filtered = allMatches.filter((product) => {
        const stock = computeProductAggregateStock(
          (product as unknown as RawProductRecord).variants ?? [],
        );
        return stock.inStock === query.inStock;
      });

      const sliced = filtered.slice(skip, skip + query.limit);
      return {
        items: sliced.map((p) =>
          mapStorefrontProductSummary(p as unknown as RawProductRecord, this.resolveMediaUrl),
        ),
        meta: buildPaginationMeta(query.page, query.limit, filtered.length),
      };
    }

    const [total, rows] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        skip,
        take: query.limit,
        orderBy,
        include: PUBLIC_PRODUCT_INCLUDE,
      }),
    ]);

    return {
      items: rows.map((p) =>
        mapStorefrontProductSummary(p as unknown as RawProductRecord, this.resolveMediaUrl),
      ),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getStorefrontProductBySlug(
    slug: string,
    query: GetStorefrontProductQueryDto,
  ): Promise<StorefrontProductDetailDto> {
    const normalizedSlug = slug.trim().toLowerCase();
    const product = await this.prisma.product.findFirst({
      where: {
        slug: normalizedSlug,
        status: ProductStatus.active,
        deletedAt: null,
        store: {
          status: StoreStatus.active,
          ...(query.storeSlug ? { slug: query.storeSlug } : {}),
        },
      },
      include: PUBLIC_PRODUCT_INCLUDE,
    });

    if (!product) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Product not found',
      });
    }

    const categoryIds = (product.productCategories ?? [])
      .filter((pc) => pc.category.isActive)
      .map((pc) => pc.category.id);

    const relatedCandidates = await this.prisma.product.findMany({
      where: {
        id: { not: product.id },
        status: ProductStatus.active,
        deletedAt: null,
        store: { status: StoreStatus.active },
        ...(categoryIds.length > 0
          ? {
              OR: [
                { productCategories: { some: { categoryId: { in: categoryIds } } } },
                { storeId: product.storeId },
              ],
            }
          : { storeId: product.storeId }),
      },
      take: 4,
      orderBy: { createdAt: 'desc' },
      include: PUBLIC_PRODUCT_INCLUDE,
    });

    return mapStorefrontProductDetail(
      product as unknown as RawProductRecord,
      relatedCandidates as unknown as RawProductRecord[],
      this.resolveMediaUrl,
    );
  }

  async listStorefrontCategories(
    query: ListStorefrontCategoriesQueryDto,
  ): Promise<PublicCategorySummaryDto[]> {
    const categories = await this.prisma.category.findMany({
      where: {
        isActive: true,
        ...(query.storeId ? { storeId: query.storeId } : {}),
        store: {
          status: StoreStatus.active,
          ...(query.storeSlug ? { slug: query.storeSlug } : {}),
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: {
            productCategories: {
              where: {
                product: {
                  status: ProductStatus.active,
                  deletedAt: null,
                },
              },
            },
          },
        },
      },
    });

    const flat = categories.map((cat) => ({
      id: cat.id,
      storeId: cat.storeId,
      parentId: cat.parentId,
      name: cat.name,
      slug: cat.slug,
      description: cat.description,
      sortOrder: cat.sortOrder,
      productCount: cat._count.productCategories,
    }));

    return buildPublicCategoryTree(flat);
  }

  async listStorefrontStores(
    query: ListStorefrontStoresQueryDto,
  ): Promise<{ items: PublicStoreSummaryDto[]; meta: PaginationMeta }> {
    const where: Prisma.StoreWhereInput = {
      status: StoreStatus.active,
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { slug: { contains: query.q, mode: 'insensitive' } },
              { description: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.categoryId || query.categorySlug
        ? {
            products: {
              some: {
                status: ProductStatus.active,
                deletedAt: null,
                productCategories: {
                  some: {
                    category: {
                      isActive: true,
                      ...(query.categoryId ? { id: query.categoryId } : {}),
                      ...(query.categorySlug ? { slug: query.categorySlug } : {}),
                    },
                  },
                },
              },
            },
          }
        : {}),
    };

    const sortField =
      query.sortBy && ALLOWED_STORE_SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortDir = query.sortOrder === SortOrder.ASC ? 'asc' : 'desc';
    const skip = (query.page - 1) * query.limit;

    const [total, stores] = await Promise.all([
      this.prisma.store.count({ where }),
      this.prisma.store.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { [sortField]: sortDir },
        select: {
          id: true,
          name: true,
          slug: true,
          description: true,
          logoUrl: true,
          defaultCurrency: true,
          createdAt: true,
          _count: {
            select: {
              products: {
                where: {
                  status: ProductStatus.active,
                  deletedAt: null,
                },
              },
            },
          },
        },
      }),
    ]);

    return {
      items: stores.map(mapPublicStore),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getStorefrontStoreByHandle(
    handle: string,
    query: ListStorefrontProductsQueryDto,
  ): Promise<StorefrontStoreDetailResponseDto> {
    const normalizedSlug = handle.trim().toLowerCase().replace(/^@+/, '');
    const store = await this.prisma.store.findFirst({
      where: {
        slug: normalizedSlug,
        status: StoreStatus.active,
      },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        logoUrl: true,
        defaultCurrency: true,
        createdAt: true,
        _count: {
          select: {
            products: {
              where: {
                status: ProductStatus.active,
                deletedAt: null,
              },
            },
          },
        },
      },
    });

    if (!store) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Store not found',
      });
    }

    const [categories, productResult] = await Promise.all([
      this.listStorefrontCategories({ storeId: store.id }),
      this.listStorefrontProducts({
        ...query,
        storeId: store.id,
        storeSlug: undefined,
      }),
    ]);

    return {
      store: mapPublicStore(store),
      categories,
      products: productResult.items,
      productsMeta: productResult.meta,
    };
  }

  // ==========================================================================
  // Merchant Category Management (tenant-scoped)
  // ==========================================================================

  async listMerchantCategories(storeId: string): Promise<MerchantCategoryDto[]> {
    const rows = await this.prisma.category.findMany({
      where: { storeId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: {
            productCategories: {
              where: {
                product: { deletedAt: null },
              },
            },
          },
        },
      },
    });

    return rows.map(mapMerchantCategory);
  }

  async createCategory(
    storeId: string,
    actorId: string,
    dto: CreateCategoryDto,
    auditMeta: RequestAuditMeta,
  ): Promise<MerchantCategoryDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (dto.parentId) {
          await this.assertStoreCategoryExists(tx, storeId, dto.parentId, 'parentId');
        }

        const created = await tx.category.create({
          data: {
            storeId,
            parentId: dto.parentId ?? null,
            name: dto.name,
            slug: dto.slug,
            description: dto.description ?? null,
            sortOrder: dto.sortOrder ?? 0,
            isActive: dto.isActive ?? true,
          },
          include: {
            _count: { select: { productCategories: true } },
          },
        });

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'category.created',
            resourceType: 'category',
            resourceId: created.id,
            afterData: {
              name: created.name,
              slug: created.slug,
              parentId: created.parentId,
              isActive: created.isActive,
            },
            ...auditMeta,
          },
          tx,
        );

        return mapMerchantCategory(created);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: ERROR_CODES.SLUG_TAKEN,
          message: 'Category slug already exists in this store',
        });
      }
      throw error;
    }
  }

  async updateCategory(
    storeId: string,
    categoryId: string,
    actorId: string,
    dto: UpdateCategoryDto,
    auditMeta: RequestAuditMeta,
  ): Promise<MerchantCategoryDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.category.findFirst({
          where: { id: categoryId, storeId },
        });
        if (!existing) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Category not found',
          });
        }

        if (dto.parentId !== undefined && dto.parentId !== null) {
          if (dto.parentId === categoryId) {
            throw new BadRequestException({
              code: ERROR_CODES.VALIDATION_ERROR,
              message: 'Request validation failed',
              details: [{ field: 'parentId', issue: 'Category cannot be its own parent' }],
            });
          }
          await this.assertNoCategoryCycle(tx, storeId, categoryId, dto.parentId);
        }

        const data: Prisma.CategoryUpdateInput = {};
        if (dto.name !== undefined) data.name = dto.name;
        if (dto.slug !== undefined) data.slug = dto.slug;
        if (dto.description !== undefined) data.description = dto.description;
        if (dto.sortOrder !== undefined) data.sortOrder = dto.sortOrder;
        if (dto.isActive !== undefined) data.isActive = dto.isActive;
        if (dto.parentId !== undefined) {
          data.parent =
            dto.parentId === null ? { disconnect: true } : { connect: { id: dto.parentId } };
        }

        const updated = await tx.category.update({
          where: { id: existing.id },
          data,
          include: {
            _count: {
              select: {
                productCategories: { where: { product: { deletedAt: null } } },
              },
            },
          },
        });

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'category.updated',
            resourceType: 'category',
            resourceId: updated.id,
            beforeData: {
              name: existing.name,
              slug: existing.slug,
              parentId: existing.parentId,
              isActive: existing.isActive,
            },
            afterData: {
              name: updated.name,
              slug: updated.slug,
              parentId: updated.parentId,
              isActive: updated.isActive,
            },
            ...auditMeta,
          },
          tx,
        );

        return mapMerchantCategory(updated);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: ERROR_CODES.SLUG_TAKEN,
          message: 'Category slug already exists in this store',
        });
      }
      throw error;
    }
  }

  async deleteCategory(
    storeId: string,
    categoryId: string,
    actorId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<{ deletedCategoryId: string }> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.category.findFirst({
        where: { id: categoryId, storeId },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Category not found',
        });
      }

      await tx.category.delete({ where: { id: existing.id } });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'category.deleted',
          resourceType: 'category',
          resourceId: existing.id,
          beforeData: { name: existing.name, slug: existing.slug },
          afterData: null,
          ...auditMeta,
        },
        tx,
      );

      return { deletedCategoryId: existing.id };
    });
  }

  // ==========================================================================
  // Merchant Product CRUD (tenant-scoped)
  // ==========================================================================

  async listMerchantProducts(
    storeId: string,
    query: ListMerchantProductsQueryDto,
  ): Promise<{ items: MerchantProductSummaryDto[]; meta: PaginationMeta }> {
    const where: Prisma.ProductWhereInput = {
      storeId,
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.categoryId
        ? { productCategories: { some: { categoryId: query.categoryId, storeId } } }
        : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { slug: { contains: query.search, mode: 'insensitive' } },
              {
                variants: {
                  some: { sku: { contains: query.search, mode: 'insensitive' } },
                },
              },
            ],
          }
        : {}),
    };

    const sortField =
      query.sortBy && ALLOWED_MERCHANT_SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortDir = query.sortOrder === SortOrder.ASC ? 'asc' : 'desc';
    const skip = (query.page - 1) * query.limit;

    const [total, products] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { [sortField]: sortDir },
        include: MERCHANT_PRODUCT_INCLUDE,
      }),
    ]);

    return {
      items: products.map((p) =>
        mapMerchantProduct(p as unknown as RawProductRecord, this.resolveMediaUrl),
      ),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getMerchantProduct(storeId: string, productId: string): Promise<MerchantProductSummaryDto> {
    const product = await this.prisma.product.findFirst({
      where: {
        id: productId,
        storeId,
        deletedAt: null,
      },
      include: MERCHANT_PRODUCT_INCLUDE,
    });

    if (!product) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Product not found',
      });
    }

    return mapMerchantProduct(product as unknown as RawProductRecord, this.resolveMediaUrl);
  }

  async createProduct(
    storeId: string,
    actorId: string,
    dto: CreateProductDto,
    auditMeta: RequestAuditMeta,
  ): Promise<MerchantProductSummaryDto> {
    try {
      const createdId = await this.prisma.$transaction(async (tx) => {
        await this.enforceProductPlanLimit(tx, storeId);

        const store = await tx.store.findUnique({
          where: { id: storeId },
          select: { id: true, defaultCurrency: true },
        });
        if (!store) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Store not found',
          });
        }

        const uniqueCategoryIds = dto.categoryIds ? Array.from(new Set(dto.categoryIds)) : [];
        if (uniqueCategoryIds.length > 0) {
          await this.assertStoreCategoriesExist(tx, storeId, uniqueCategoryIds);
        }

        const product = await tx.product.create({
          data: {
            storeId,
            title: dto.title,
            slug: dto.slug,
            description: dto.description ?? null,
            status: dto.status ?? ProductStatus.draft,
            basePrice: dto.basePrice,
            compareAtPrice: dto.compareAtPrice ?? null,
            currency: dto.currency ?? store.defaultCurrency ?? 'INR',
            skuPrefix: dto.skuPrefix ?? null,
            metadata: (dto.metadata ?? {}) as Prisma.InputJsonValue,
          },
        });

        for (const categoryId of uniqueCategoryIds) {
          await tx.productCategory.create({
            data: {
              storeId,
              productId: product.id,
              categoryId,
            },
          });
        }

        if (dto.initialVariant) {
          const initialQty = dto.initialVariant.initialStock ?? 0;
          const variant = await tx.productVariant.create({
            data: {
              storeId,
              productId: product.id,
              title: dto.initialVariant.title,
              sku: dto.initialVariant.sku,
              barcode: dto.initialVariant.barcode ?? null,
              price: dto.initialVariant.price,
              compareAtPrice: dto.initialVariant.compareAtPrice ?? null,
              options: (dto.initialVariant.options ?? {}) as Prisma.InputJsonValue,
              isDefault: true,
              isActive: true,
            },
          });

          const inv = await tx.inventoryItem.create({
            data: {
              storeId,
              variantId: variant.id,
              onHand: initialQty,
              reserved: 0,
              lowStockThreshold: dto.initialVariant.lowStockThreshold ?? 5,
              trackInventory: dto.initialVariant.trackInventory ?? true,
            },
          });

          if (initialQty > 0) {
            await tx.inventoryMovement.create({
              data: {
                storeId,
                inventoryItemId: inv.id,
                delta: initialQty,
                reason: InventoryMovementReason.initial,
                referenceType: 'product_variant',
                referenceId: variant.id,
                note: 'Initial variant stock',
                actorId,
              },
            });
          }
        }

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'product.created',
            resourceType: 'product',
            resourceId: product.id,
            afterData: {
              title: product.title,
              slug: product.slug,
              status: product.status,
              basePrice: Number(product.basePrice),
              currency: product.currency,
            },
            ...auditMeta,
          },
          tx,
        );

        return product.id;
      });

      return this.getMerchantProduct(storeId, createdId);
    } catch (error) {
      if (isUniqueConstraintError(error, 'sku')) {
        throw new ConflictException({
          code: ERROR_CODES.SKU_TAKEN,
          message: 'Variant SKU already exists in this store',
        });
      }
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: ERROR_CODES.SLUG_TAKEN,
          message: 'Product slug already exists in this store',
        });
      }
      throw error;
    }
  }

  async updateProduct(
    storeId: string,
    productId: string,
    actorId: string,
    dto: UpdateProductDto,
    auditMeta: RequestAuditMeta,
  ): Promise<MerchantProductSummaryDto> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const existing = await tx.product.findFirst({
          where: { id: productId, storeId, deletedAt: null },
        });
        if (!existing) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Product not found',
          });
        }

        if (dto.categoryIds !== undefined) {
          const uniqueCategoryIds = Array.from(new Set(dto.categoryIds));
          if (uniqueCategoryIds.length > 0) {
            await this.assertStoreCategoriesExist(tx, storeId, uniqueCategoryIds);
          }
          await tx.productCategory.deleteMany({
            where: { productId: existing.id, storeId },
          });
          for (const categoryId of uniqueCategoryIds) {
            await tx.productCategory.create({
              data: {
                storeId,
                productId: existing.id,
                categoryId,
              },
            });
          }
        }

        const data: Prisma.ProductUpdateInput = {};
        if (dto.title !== undefined) data.title = dto.title;
        if (dto.slug !== undefined) data.slug = dto.slug;
        if (dto.description !== undefined) data.description = dto.description;
        if (dto.status !== undefined) data.status = dto.status;
        if (dto.basePrice !== undefined) data.basePrice = dto.basePrice;
        if (dto.compareAtPrice !== undefined) data.compareAtPrice = dto.compareAtPrice;
        if (dto.currency !== undefined) data.currency = dto.currency;
        if (dto.skuPrefix !== undefined) data.skuPrefix = dto.skuPrefix;
        if (dto.metadata !== undefined) data.metadata = dto.metadata as Prisma.InputJsonValue;

        const updated =
          Object.keys(data).length > 0
            ? await tx.product.update({
                where: { id: existing.id },
                data,
              })
            : existing;

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'product.updated',
            resourceType: 'product',
            resourceId: existing.id,
            beforeData: {
              title: existing.title,
              slug: existing.slug,
              status: existing.status,
              basePrice: Number(existing.basePrice),
            },
            afterData: {
              title: updated.title,
              slug: updated.slug,
              status: updated.status,
              basePrice: Number(updated.basePrice),
            },
            ...auditMeta,
          },
          tx,
        );
      });

      return this.getMerchantProduct(storeId, productId);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: ERROR_CODES.SLUG_TAKEN,
          message: 'Product slug already exists in this store',
        });
      }
      throw error;
    }
  }

  async deleteProduct(
    storeId: string,
    productId: string,
    actorId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<{ deletedProductId: string; deletedAt: Date }> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.product.findFirst({
        where: { id: productId, storeId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Product not found',
        });
      }

      const deletedAt = new Date();
      await tx.product.update({
        where: { id: existing.id },
        data: {
          deletedAt,
          status: ProductStatus.archived,
        },
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'product.deleted',
          resourceType: 'product',
          resourceId: existing.id,
          beforeData: {
            title: existing.title,
            slug: existing.slug,
            status: existing.status,
          },
          afterData: {
            deletedAt: deletedAt.toISOString(),
            status: ProductStatus.archived,
          },
          ...auditMeta,
        },
        tx,
      );

      return { deletedProductId: existing.id, deletedAt };
    });
  }

  // ==========================================================================
  // Product Variants (tenant-scoped)
  // ==========================================================================

  async createVariant(
    storeId: string,
    productId: string,
    actorId: string,
    dto: CreateVariantDto,
    auditMeta: RequestAuditMeta,
  ): Promise<MerchantVariantDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.assertStoreProductExists(tx, storeId, productId);

        if (dto.isDefault) {
          await tx.productVariant.updateMany({
            where: { productId, storeId, isDefault: true },
            data: { isDefault: false },
          });
        }

        const variant = await tx.productVariant.create({
          data: {
            storeId,
            productId,
            title: dto.title,
            sku: dto.sku,
            barcode: dto.barcode ?? null,
            price: dto.price,
            compareAtPrice: dto.compareAtPrice ?? null,
            options: (dto.options ?? {}) as Prisma.InputJsonValue,
            isDefault: dto.isDefault ?? false,
            isActive: dto.isActive ?? true,
          },
        });

        const initialQty = dto.initialStock ?? 0;
        const inventoryItem = await tx.inventoryItem.create({
          data: {
            storeId,
            variantId: variant.id,
            onHand: initialQty,
            reserved: 0,
            lowStockThreshold: dto.lowStockThreshold ?? 5,
            trackInventory: dto.trackInventory ?? true,
          },
        });

        if (initialQty > 0) {
          await tx.inventoryMovement.create({
            data: {
              storeId,
              inventoryItemId: inventoryItem.id,
              delta: initialQty,
              reason: InventoryMovementReason.initial,
              referenceType: 'product_variant',
              referenceId: variant.id,
              note: 'Initial variant stock',
              actorId,
            },
          });
        }

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'variant.created',
            resourceType: 'product_variant',
            resourceId: variant.id,
            afterData: {
              productId,
              title: variant.title,
              sku: variant.sku,
              price: Number(variant.price),
              initialStock: initialQty,
            },
            ...auditMeta,
          },
          tx,
        );

        return mapMerchantVariant({ ...variant, inventoryItem });
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: ERROR_CODES.SKU_TAKEN,
          message: 'Variant SKU already exists in this store',
        });
      }
      throw error;
    }
  }

  async updateVariant(
    storeId: string,
    productId: string,
    variantId: string,
    actorId: string,
    dto: UpdateVariantDto,
    auditMeta: RequestAuditMeta,
  ): Promise<MerchantVariantDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.assertStoreProductExists(tx, storeId, productId);

        const existing = await tx.productVariant.findFirst({
          where: { id: variantId, productId, storeId },
          include: { inventoryItem: true },
        });
        if (!existing) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Product variant not found',
          });
        }

        if (dto.isDefault === true && !existing.isDefault) {
          await tx.productVariant.updateMany({
            where: { productId, storeId, isDefault: true, id: { not: variantId } },
            data: { isDefault: false },
          });
        }

        const data: Prisma.ProductVariantUpdateInput = {};
        if (dto.title !== undefined) data.title = dto.title;
        if (dto.sku !== undefined) data.sku = dto.sku;
        if (dto.barcode !== undefined) data.barcode = dto.barcode;
        if (dto.price !== undefined) data.price = dto.price;
        if (dto.compareAtPrice !== undefined) data.compareAtPrice = dto.compareAtPrice;
        if (dto.options !== undefined) data.options = dto.options as Prisma.InputJsonValue;
        if (dto.isDefault !== undefined) data.isDefault = dto.isDefault;
        if (dto.isActive !== undefined) data.isActive = dto.isActive;

        const updated =
          Object.keys(data).length > 0
            ? await tx.productVariant.update({
                where: { id: existing.id },
                data,
                include: { inventoryItem: true },
              })
            : existing;

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'variant.updated',
            resourceType: 'product_variant',
            resourceId: existing.id,
            beforeData: {
              title: existing.title,
              sku: existing.sku,
              price: Number(existing.price),
              isActive: existing.isActive,
            },
            afterData: {
              title: updated.title,
              sku: updated.sku,
              price: Number(updated.price),
              isActive: updated.isActive,
            },
            ...auditMeta,
          },
          tx,
        );

        return mapMerchantVariant(updated);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: ERROR_CODES.SKU_TAKEN,
          message: 'Variant SKU already exists in this store',
        });
      }
      throw error;
    }
  }

  async deleteVariant(
    storeId: string,
    productId: string,
    variantId: string,
    actorId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<{ deletedVariantId: string }> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertStoreProductExists(tx, storeId, productId);

      const existing = await tx.productVariant.findFirst({
        where: { id: variantId, productId, storeId },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Product variant not found',
        });
      }

      await tx.productVariant.delete({ where: { id: existing.id } });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'variant.deleted',
          resourceType: 'product_variant',
          resourceId: existing.id,
          beforeData: {
            productId,
            title: existing.title,
            sku: existing.sku,
          },
          afterData: null,
          ...auditMeta,
        },
        tx,
      );

      return { deletedVariantId: existing.id };
    });
  }

  // ==========================================================================
  // Inventory Management (tenant-scoped, server-validated)
  // ==========================================================================

  async getVariantInventory(
    storeId: string,
    productId: string,
    variantId: string,
  ): Promise<MerchantInventoryDto> {
    await this.assertStoreProductExists(this.prisma, storeId, productId);

    const variant = await this.prisma.productVariant.findFirst({
      where: { id: variantId, productId, storeId },
      include: {
        inventoryItem: {
          include: {
            movements: {
              orderBy: { createdAt: 'desc' },
              take: 25,
            },
          },
        },
      },
    });

    if (!variant || !variant.inventoryItem) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Inventory item not found for this variant',
      });
    }

    return mapInventoryItem(variant.inventoryItem);
  }

  async adjustVariantInventory(
    storeId: string,
    productId: string,
    variantId: string,
    actorId: string,
    dto: AdjustInventoryDto,
    auditMeta: RequestAuditMeta,
  ): Promise<MerchantInventoryDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertStoreProductExists(tx, storeId, productId);

      const variant = await tx.productVariant.findFirst({
        where: { id: variantId, productId, storeId },
        include: { inventoryItem: true },
      });

      if (!variant) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Product variant not found',
        });
      }

      // Lock any existing inventory row before reading balances to prevent lost updates
      // and ensure onHand >= reserved holds under concurrent stock adjustments or reservations.
      let existingItem = variant.inventoryItem;
      if (typeof tx.$queryRawUnsafe === 'function') {
        await tx.$queryRawUnsafe(
          'SELECT id FROM public.inventory_items WHERE variant_id = $1::uuid FOR UPDATE',
          variant.id,
        );
        existingItem = await tx.inventoryItem.findUnique({
          where: { variantId: variant.id },
        });
      }

      const currentItem =
        existingItem ??
        (await tx.inventoryItem.create({
          data: {
            storeId,
            variantId: variant.id,
            onHand: 0,
            reserved: 0,
            lowStockThreshold: 5,
            trackInventory: true,
          },
        }));

      const nextOnHand = currentItem.onHand + dto.delta;
      if (nextOnHand < 0) {
        throw new BadRequestException({
          code: ERROR_CODES.INVALID_INVENTORY_ADJUSTMENT,
          message: `Inventory cannot become negative (current onHand: ${currentItem.onHand}, delta: ${dto.delta})`,
        });
      }

      if (nextOnHand < currentItem.reserved) {
        throw new BadRequestException({
          code: ERROR_CODES.INVALID_INVENTORY_ADJUSTMENT,
          message: `Inventory onHand (${nextOnHand}) cannot be lower than reserved stock (${currentItem.reserved})`,
        });
      }

      const updated = await tx.inventoryItem.update({
        where: { id: currentItem.id },
        data: { onHand: nextOnHand },
      });

      const movement = await tx.inventoryMovement.create({
        data: {
          storeId,
          inventoryItemId: currentItem.id,
          delta: dto.delta,
          reason: dto.reason,
          referenceType: 'product_variant',
          referenceId: variant.id,
          note: dto.note ?? null,
          actorId,
        },
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'inventory.adjusted',
          resourceType: 'inventory_item',
          resourceId: updated.id,
          beforeData: { onHand: currentItem.onHand, reserved: currentItem.reserved },
          afterData: {
            onHand: updated.onHand,
            reserved: updated.reserved,
            delta: dto.delta,
            reason: dto.reason,
          },
          ...auditMeta,
        },
        tx,
      );

      return mapInventoryItem({ ...updated, movements: [movement] });
    });
  }

  async updateVariantInventorySettings(
    storeId: string,
    productId: string,
    variantId: string,
    actorId: string,
    dto: UpdateInventorySettingsDto,
    auditMeta: RequestAuditMeta,
  ): Promise<MerchantInventoryDto> {
    if (dto.lowStockThreshold === undefined && dto.trackInventory === undefined) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'At least one inventory setting (lowStockThreshold or trackInventory) is required',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      await this.assertStoreProductExists(tx, storeId, productId);

      const variant = await tx.productVariant.findFirst({
        where: { id: variantId, productId, storeId },
        include: { inventoryItem: true },
      });

      if (!variant || !variant.inventoryItem) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Inventory item not found for this variant',
        });
      }

      const existing = variant.inventoryItem;
      const updated = await tx.inventoryItem.update({
        where: { id: existing.id },
        data: {
          ...(dto.lowStockThreshold !== undefined
            ? { lowStockThreshold: dto.lowStockThreshold }
            : {}),
          ...(dto.trackInventory !== undefined ? { trackInventory: dto.trackInventory } : {}),
        },
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'inventory.settings_updated',
          resourceType: 'inventory_item',
          resourceId: updated.id,
          beforeData: {
            lowStockThreshold: existing.lowStockThreshold,
            trackInventory: existing.trackInventory,
          },
          afterData: {
            lowStockThreshold: updated.lowStockThreshold,
            trackInventory: updated.trackInventory,
          },
          ...auditMeta,
        },
        tx,
      );

      return mapInventoryItem(updated);
    });
  }

  // ==========================================================================
  // Product Media & Supabase Storage (tenant-scoped)
  // ==========================================================================

  async createProductMediaUploadUrl(
    storeId: string,
    productId: string,
    dto: CreateMediaUploadUrlDto,
  ): Promise<MediaUploadUrlResponseDto> {
    await this.assertStoreProductExists(this.prisma, storeId, productId);

    if (
      !ALLOWED_PRODUCT_MEDIA_MIME_TYPES.includes(
        dto.mimeType as (typeof ALLOWED_PRODUCT_MEDIA_MIME_TYPES)[number],
      )
    ) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Unsupported media MIME type',
      });
    }

    if (dto.sizeBytes < 1 || dto.sizeBytes > MAX_PRODUCT_MEDIA_SIZE_BYTES) {
      throw new BadRequestException({
        code: ERROR_CODES.PAYLOAD_TOO_LARGE,
        message: `Media file exceeds maximum allowed size (${MAX_PRODUCT_MEDIA_SIZE_BYTES} bytes)`,
      });
    }

    const extension = MIME_TO_EXTENSION[dto.mimeType] ?? 'jpg';
    const storagePath = `stores/${storeId}/products/${productId}/${randomUUID()}.${extension}`;

    const signed = await this.supabaseService.createSignedProductMediaUpload(storagePath);

    return {
      bucket: PRODUCT_MEDIA_BUCKET,
      storagePath: signed.path,
      signedUrl: signed.signedUrl,
      token: signed.token,
      publicUrl: signed.publicUrl,
      maxBytes: MAX_PRODUCT_MEDIA_SIZE_BYTES,
    };
  }

  async registerProductMedia(
    storeId: string,
    productId: string,
    actorId: string,
    dto: RegisterProductMediaDto,
    auditMeta: RequestAuditMeta,
  ): Promise<PublicProductMediaDto> {
    this.assertSafeProductStoragePath(storeId, productId, dto.storagePath);

    return this.prisma.$transaction(async (tx) => {
      await this.assertStoreProductExists(tx, storeId, productId);

      if (dto.isPrimary) {
        await tx.productMedia.updateMany({
          where: { productId, storeId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      const created = await tx.productMedia.create({
        data: {
          storeId,
          productId,
          storagePath: dto.storagePath,
          altText: dto.altText ?? null,
          mimeType: dto.mimeType,
          sizeBytes: BigInt(dto.sizeBytes),
          sortOrder: dto.sortOrder ?? 0,
          isPrimary: dto.isPrimary ?? false,
        },
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'media.created',
          resourceType: 'product_media',
          resourceId: created.id,
          afterData: {
            productId,
            storagePath: created.storagePath,
            mimeType: created.mimeType,
            isPrimary: created.isPrimary,
          },
          ...auditMeta,
        },
        tx,
      );

      return mapMediaItem(created, this.resolveMediaUrl);
    });
  }

  async updateProductMedia(
    storeId: string,
    productId: string,
    mediaId: string,
    actorId: string,
    dto: UpdateProductMediaDto,
    auditMeta: RequestAuditMeta,
  ): Promise<PublicProductMediaDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertStoreProductExists(tx, storeId, productId);

      const existing = await tx.productMedia.findFirst({
        where: { id: mediaId, productId, storeId },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Product media not found',
        });
      }

      if (dto.isPrimary === true && !existing.isPrimary) {
        await tx.productMedia.updateMany({
          where: { productId, storeId, isPrimary: true, id: { not: mediaId } },
          data: { isPrimary: false },
        });
      }

      const updated = await tx.productMedia.update({
        where: { id: existing.id },
        data: {
          ...(dto.altText !== undefined ? { altText: dto.altText } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isPrimary !== undefined ? { isPrimary: dto.isPrimary } : {}),
        },
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'media.updated',
          resourceType: 'product_media',
          resourceId: updated.id,
          beforeData: {
            altText: existing.altText,
            sortOrder: existing.sortOrder,
            isPrimary: existing.isPrimary,
          },
          afterData: {
            altText: updated.altText,
            sortOrder: updated.sortOrder,
            isPrimary: updated.isPrimary,
          },
          ...auditMeta,
        },
        tx,
      );

      return mapMediaItem(updated, this.resolveMediaUrl);
    });
  }

  async deleteProductMedia(
    storeId: string,
    productId: string,
    mediaId: string,
    actorId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<{ deletedMediaId: string }> {
    const deletedPath = await this.prisma.$transaction(async (tx) => {
      await this.assertStoreProductExists(tx, storeId, productId);

      const existing = await tx.productMedia.findFirst({
        where: { id: mediaId, productId, storeId },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Product media not found',
        });
      }

      await tx.productMedia.delete({ where: { id: existing.id } });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'media.deleted',
          resourceType: 'product_media',
          resourceId: existing.id,
          beforeData: {
            productId,
            storagePath: existing.storagePath,
          },
          afterData: null,
          ...auditMeta,
        },
        tx,
      );

      return existing.storagePath;
    });

    if (deletedPath.startsWith(`stores/${storeId}/products/${productId}/`)) {
      await this.supabaseService.removeProductMediaObject(deletedPath);
    }

    return { deletedMediaId: mediaId };
  }

  // ==========================================================================
  // Internal Guard & Constraint Helpers
  // ==========================================================================

  private buildStorefrontProductOrderBy(
    query: ListStorefrontProductsQueryDto,
  ): Prisma.ProductOrderByWithRelationInput {
    switch (query.sort) {
      case 'price-asc':
        return { basePrice: 'asc' };
      case 'price-desc':
        return { basePrice: 'desc' };
      case 'popular':
      case 'newest':
        return { createdAt: 'desc' };
      default: {
        const sortField =
          query.sortBy && ALLOWED_STOREFRONT_SORT_FIELDS.has(query.sortBy)
            ? query.sortBy
            : 'createdAt';
        const sortDir = query.sortOrder === SortOrder.ASC ? 'asc' : 'desc';
        return { [sortField]: sortDir };
      }
    }
  }

  private assertSafeProductStoragePath(
    storeId: string,
    productId: string,
    storagePath: string,
  ): void {
    const expectedPrefix = `stores/${storeId}/products/${productId}/`;
    if (
      !storagePath.startsWith(expectedPrefix) ||
      storagePath.includes('..') ||
      storagePath.includes('\\')
    ) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [
          {
            field: 'storagePath',
            issue: 'storagePath must stay scoped under the target store and product directory',
          },
        ],
      });
    }
  }

  private async assertStoreProductExists(
    client: Prisma.TransactionClient | PrismaService,
    storeId: string,
    productId: string,
  ): Promise<void> {
    const product = await client.product.findFirst({
      where: { id: productId, storeId, deletedAt: null },
      select: { id: true },
    });
    if (!product) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Product not found',
      });
    }
  }

  private async assertStoreCategoryExists(
    client: Prisma.TransactionClient,
    storeId: string,
    categoryId: string,
    fieldName: string,
  ): Promise<void> {
    const cat = await client.category.findFirst({
      where: { id: categoryId, storeId },
      select: { id: true },
    });
    if (!cat) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [{ field: fieldName, issue: 'Referenced category does not belong to this store' }],
      });
    }
  }

  private async assertStoreCategoriesExist(
    client: Prisma.TransactionClient,
    storeId: string,
    categoryIds: readonly string[],
  ): Promise<void> {
    const count = await client.category.count({
      where: {
        id: { in: [...categoryIds] },
        storeId,
      },
    });
    if (count !== categoryIds.length) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [
          {
            field: 'categoryIds',
            issue: 'One or more categoryIds do not belong to this store',
          },
        ],
      });
    }
  }

  private async assertNoCategoryCycle(
    client: Prisma.TransactionClient,
    storeId: string,
    categoryId: string,
    proposedParentId: string,
  ): Promise<void> {
    await this.assertStoreCategoryExists(client, storeId, proposedParentId, 'parentId');

    let cursor: string | null = proposedParentId;
    const visited = new Set<string>([categoryId]);

    while (cursor) {
      if (visited.has(cursor)) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Request validation failed',
          details: [{ field: 'parentId', issue: 'Category hierarchy cannot contain a cycle' }],
        });
      }
      visited.add(cursor);

      const parentRow: { parentId: string | null } | null = await client.category.findFirst({
        where: { id: cursor, storeId },
        select: { parentId: true },
      });
      cursor = parentRow?.parentId ?? null;
    }
  }

  private async enforceProductPlanLimit(
    tx: Prisma.TransactionClient,
    storeId: string,
  ): Promise<void> {
    const subscription = await tx.subscription.findFirst({
      where: {
        storeId,
        status: {
          in: [SubscriptionStatus.active, SubscriptionStatus.past_due, SubscriptionStatus.pending],
        },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        plan: {
          select: {
            entitlements: {
              where: { key: 'max_products' },
              select: { limitValue: true, featureEnabled: true },
            },
          },
        },
      },
    });

    const entitlement = subscription?.plan.entitlements[0];
    if (!entitlement || entitlement.limitValue === null) {
      return;
    }

    const currentCount = await tx.product.count({
      where: {
        storeId,
        deletedAt: null,
      },
    });

    if (currentCount >= entitlement.limitValue) {
      throw new ForbiddenException({
        code: ERROR_CODES.PLAN_LIMIT_EXCEEDED,
        message: `Store product limit (${entitlement.limitValue}) reached for current subscription plan`,
      });
    }
  }
}
