import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Category,
  Prisma,
  ProductMedia,
  ProductStatus,
  ProductVariant,
  StoreStatus,
} from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import {
  buildPaginationMeta,
  PaginationMeta,
  SortOrder,
} from '../../common/dto/pagination-query.dto';
import { ValidatedEnv } from '../../config/env.validation';
import { PrismaService } from '../../database/prisma.service';
import {
  buildStoragePublicUrl,
  CATALOG_SLUG_PATTERN,
  formatOptionalMoney,
  formatRequiredMoney,
} from '../catalog/catalog.utils';
import { toDecimalFilterRange } from '../products/products.mapper';
import {
  ListStorefrontProductsQueryDto,
  StorefrontCategoryDto,
  StorefrontMediaDto,
  StorefrontOverviewDto,
  StorefrontProductDetailDto,
  StorefrontProductSort,
  StorefrontProductSummaryDto,
  StorefrontVariantDto,
} from './dto/storefront.dto';

interface VariantWithInventory extends ProductVariant {
  inventoryItem?: {
    onHand: number;
    reserved: number;
    trackInventory: boolean;
  } | null;
}

function mapStorefrontMedia(
  media: ProductMedia,
  supabaseUrl: string | undefined,
  bucket: string,
): StorefrontMediaDto {
  return {
    id: media.id,
    publicUrl: buildStoragePublicUrl(supabaseUrl, bucket, media.storagePath),
    altText: media.altText,
    sortOrder: media.sortOrder,
    isPrimary: media.isPrimary,
  };
}

function isVariantInStock(variant: VariantWithInventory): boolean {
  if (!variant.inventoryItem || !variant.inventoryItem.trackInventory) {
    return true;
  }
  return variant.inventoryItem.onHand - variant.inventoryItem.reserved > 0;
}

function mapStorefrontVariant(variant: VariantWithInventory): StorefrontVariantDto {
  return {
    id: variant.id,
    title: variant.title,
    sku: variant.sku,
    price: formatRequiredMoney(variant.price),
    compareAtPrice: formatOptionalMoney(variant.compareAtPrice),
    options: (variant.options ?? {}) as Record<string, unknown>,
    isDefault: variant.isDefault,
    inStock: isVariantInStock(variant),
  };
}

function mapStorefrontCategoryFlat(cat: Category): StorefrontCategoryDto {
  return {
    id: cat.id,
    parentId: cat.parentId,
    name: cat.name,
    slug: cat.slug,
    description: cat.description,
    sortOrder: cat.sortOrder,
  };
}

function resolveVisiblyActiveCategories(allCategories: readonly Category[]): Category[] {
  const byId = new Map<string, Category>(allCategories.map((c) => [c.id, c]));
  const memo = new Map<string, boolean>();

  const isVisiblyActive = (id: string, visiting = new Set<string>()): boolean => {
    if (memo.has(id)) {
      return memo.get(id)!;
    }
    if (visiting.has(id)) {
      return false;
    }
    const cat = byId.get(id);
    if (!cat || !cat.isActive) {
      memo.set(id, false);
      return false;
    }
    if (!cat.parentId) {
      memo.set(id, true);
      return true;
    }
    visiting.add(id);
    const parentOk = isVisiblyActive(cat.parentId, visiting);
    memo.set(id, parentOk);
    return parentOk;
  };

  return allCategories.filter((cat) => isVisiblyActive(cat.id));
}

function buildStorefrontCategoryTree(
  visibleCategories: readonly Category[],
): StorefrontCategoryDto[] {
  const nodeMap = new Map<string, StorefrontCategoryDto>();
  for (const cat of visibleCategories) {
    nodeMap.set(cat.id, { ...mapStorefrontCategoryFlat(cat), children: [] });
  }

  const roots: StorefrontCategoryDto[] = [];
  for (const cat of visibleCategories) {
    const node = nodeMap.get(cat.id)!;
    if (cat.parentId && nodeMap.has(cat.parentId)) {
      nodeMap.get(cat.parentId)!.children!.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
}

function collectCategoryAndDescendantIds(
  rootCategoryId: string,
  visibleCategories: readonly Category[],
): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const cat of visibleCategories) {
    if (cat.parentId) {
      const list = childrenByParent.get(cat.parentId) ?? [];
      list.push(cat.id);
      childrenByParent.set(cat.parentId, list);
    }
  }

  const result: string[] = [];
  const queue = [rootCategoryId];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    result.push(current);
    const children = childrenByParent.get(current) ?? [];
    for (const childId of children) {
      queue.push(childId);
    }
  }
  return result;
}

/**
 * Provides public, read-only storefront endpoints for active stores and published products.
 */
@Injectable()
export class StorefrontService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<ValidatedEnv, true>,
  ) {}

  private getMediaConfig(): { supabaseUrl: string | undefined; bucket: string } {
    return {
      supabaseUrl: this.configService.get('SUPABASE_URL', { infer: true }),
      bucket: this.configService.get('SUPABASE_STORAGE_BUCKET_MEDIA', { infer: true }),
    };
  }

  async getOverview(storeSlug: string): Promise<StorefrontOverviewDto> {
    const store = await this.resolveActiveStoreOrThrow(storeSlug);
    const allCategories = await this.prisma.category.findMany({
      where: { storeId: store.id },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    const visibleCategories = resolveVisiblyActiveCategories(allCategories);

    return {
      id: store.id,
      name: store.name,
      slug: store.slug,
      description: store.description,
      logoUrl: store.logoUrl,
      defaultCurrency: store.defaultCurrency,
      categories: buildStorefrontCategoryTree(visibleCategories),
    };
  }

  async listCategories(storeSlug: string): Promise<StorefrontCategoryDto[]> {
    const store = await this.resolveActiveStoreOrThrow(storeSlug);
    const allCategories = await this.prisma.category.findMany({
      where: { storeId: store.id },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    const visibleCategories = resolveVisiblyActiveCategories(allCategories);
    return buildStorefrontCategoryTree(visibleCategories);
  }

  async listProducts(
    storeSlug: string,
    query: ListStorefrontProductsQueryDto,
  ): Promise<{ items: StorefrontProductSummaryDto[]; meta: PaginationMeta }> {
    if (query.minPrice && query.maxPrice) {
      if (new Prisma.Decimal(query.minPrice).greaterThan(new Prisma.Decimal(query.maxPrice))) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Request validation failed',
          details: [{ field: 'minPrice', issue: 'minPrice cannot exceed maxPrice' }],
        });
      }
    }

    const store = await this.resolveActiveStoreOrThrow(storeSlug);

    const allCategories = await this.prisma.category.findMany({
      where: { storeId: store.id },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const visibleCategories = resolveVisiblyActiveCategories(allCategories);
    const visibleCategoryMap = new Map(visibleCategories.map((c) => [c.id, c]));

    let scopedCategoryIds: string[] | null = null;
    if (query.categoryId || query.categorySlug) {
      const targetCategory = visibleCategories.find(
        (c) =>
          (query.categoryId ? c.id === query.categoryId : true) &&
          (query.categorySlug ? c.slug === query.categorySlug : true),
      );
      if (!targetCategory) {
        return {
          items: [],
          meta: buildPaginationMeta(query.page, query.limit, 0),
        };
      }
      scopedCategoryIds = collectCategoryAndDescendantIds(targetCategory.id, visibleCategories);
    }

    const priceRange = toDecimalFilterRange(query.minPrice, query.maxPrice);
    const orderBy = this.resolveProductOrderBy(query);
    const skip = (query.page - 1) * query.limit;

    const where: Prisma.ProductWhereInput = {
      storeId: store.id,
      status: ProductStatus.active,
      deletedAt: null,
      ...(priceRange ? { basePrice: priceRange } : {}),
      ...(scopedCategoryIds
        ? {
            productCategories: {
              some: {
                storeId: store.id,
                categoryId: { in: scopedCategoryIds },
              },
            },
          }
        : {}),
      ...(query.inStock === true
        ? {
            variants: {
              some: {
                storeId: store.id,
                isActive: true,
                OR: [
                  { inventoryItem: null },
                  { inventoryItem: { trackInventory: false } },
                  { inventoryItem: { onHand: { gt: 0 } } },
                ],
              },
            },
          }
        : query.inStock === false
          ? {
              NOT: {
                variants: {
                  some: {
                    storeId: store.id,
                    isActive: true,
                    OR: [
                      { inventoryItem: null },
                      { inventoryItem: { trackInventory: false } },
                      { inventoryItem: { onHand: { gt: 0 } } },
                    ],
                  },
                },
              },
            }
          : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
              { slug: { contains: query.search, mode: 'insensitive' } },
              {
                variants: {
                  some: {
                    storeId: store.id,
                    isActive: true,
                    sku: { contains: query.search, mode: 'insensitive' },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [total, products] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        skip,
        take: query.limit,
        orderBy,
        include: {
          productCategories: {
            select: { categoryId: true },
          },
          media: {
            orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
            take: 1,
          },
          variants: {
            where: { isActive: true },
            orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
            include: {
              inventoryItem: {
                select: { onHand: true, reserved: true, trackInventory: true },
              },
            },
          },
        },
      }),
    ]);

    const { supabaseUrl, bucket } = this.getMediaConfig();

    const items: StorefrontProductSummaryDto[] = products.map((product) => {
      const activeVariants = product.variants as VariantWithInventory[];
      const defaultVar = activeVariants[0] ?? null;
      const primaryMedia = product.media[0] ?? null;
      const categories = product.productCategories
        .map((pc) => visibleCategoryMap.get(pc.categoryId))
        .filter((cat): cat is Category => Boolean(cat))
        .map(mapStorefrontCategoryFlat);

      return {
        id: product.id,
        title: product.title,
        slug: product.slug,
        description: product.description,
        basePrice: formatRequiredMoney(product.basePrice),
        compareAtPrice: formatOptionalMoney(product.compareAtPrice),
        currency: product.currency,
        primaryMedia: primaryMedia ? mapStorefrontMedia(primaryMedia, supabaseUrl, bucket) : null,
        categories,
        defaultVariant: defaultVar ? mapStorefrontVariant(defaultVar) : null,
        activeVariantCount: activeVariants.length,
        createdAt: product.createdAt,
      };
    });

    return {
      items,
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getProductDetail(
    storeSlug: string,
    productSlug: string,
  ): Promise<StorefrontProductDetailDto> {
    const normalizedProductSlug = productSlug.trim().toLowerCase();
    if (!CATALOG_SLUG_PATTERN.test(normalizedProductSlug)) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Product not found',
      });
    }

    const store = await this.resolveActiveStoreOrThrow(storeSlug);
    const product = await this.prisma.product.findFirst({
      where: {
        storeId: store.id,
        slug: normalizedProductSlug,
        status: ProductStatus.active,
        deletedAt: null,
      },
      include: {
        productCategories: {
          select: { categoryId: true },
        },
        variants: {
          where: { isActive: true },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
          include: {
            inventoryItem: {
              select: { onHand: true, reserved: true, trackInventory: true },
            },
          },
        },
        media: {
          orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
        },
      },
    });

    if (!product) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Product not found',
      });
    }

    const allCategories = await this.prisma.category.findMany({
      where: { storeId: store.id },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const visibleCategories = resolveVisiblyActiveCategories(allCategories);
    const visibleCategoryMap = new Map(visibleCategories.map((c) => [c.id, c]));

    const { supabaseUrl, bucket } = this.getMediaConfig();
    const activeVariants = (product.variants as VariantWithInventory[]).map(mapStorefrontVariant);
    const mediaList = product.media.map((m) => mapStorefrontMedia(m, supabaseUrl, bucket));
    const categories = product.productCategories
      .map((pc) => visibleCategoryMap.get(pc.categoryId))
      .filter((cat): cat is Category => Boolean(cat))
      .map(mapStorefrontCategoryFlat);

    return {
      id: product.id,
      title: product.title,
      slug: product.slug,
      description: product.description,
      basePrice: formatRequiredMoney(product.basePrice),
      compareAtPrice: formatOptionalMoney(product.compareAtPrice),
      currency: product.currency,
      metadata: (product.metadata ?? {}) as Record<string, unknown>,
      primaryMedia: mediaList.find((m) => m.isPrimary) ?? mediaList[0] ?? null,
      categories,
      defaultVariant: activeVariants[0] ?? null,
      activeVariantCount: activeVariants.length,
      variants: activeVariants,
      media: mediaList,
      createdAt: product.createdAt,
    };
  }

  private async resolveActiveStoreOrThrow(storeSlug: string) {
    const normalizedSlug = storeSlug.trim().toLowerCase();
    if (!CATALOG_SLUG_PATTERN.test(normalizedSlug)) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Storefront not found',
      });
    }

    const store = await this.prisma.store.findUnique({
      where: { slug: normalizedSlug },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        logoUrl: true,
        defaultCurrency: true,
        status: true,
      },
    });

    if (!store || store.status !== StoreStatus.active) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Storefront not found',
      });
    }

    return store;
  }

  private resolveProductOrderBy(
    query: ListStorefrontProductsQueryDto,
  ): Prisma.ProductOrderByWithRelationInput {
    switch (query.sort) {
      case StorefrontProductSort.OLDEST:
        return { createdAt: 'asc' };
      case StorefrontProductSort.PRICE_ASC:
        return { basePrice: 'asc' };
      case StorefrontProductSort.PRICE_DESC:
        return { basePrice: 'desc' };
      case StorefrontProductSort.TITLE_ASC:
        return { title: 'asc' };
      case StorefrontProductSort.TITLE_DESC:
        return { title: 'desc' };
      case StorefrontProductSort.NEWEST:
        return { createdAt: 'desc' };
      default: {
        const dir = query.sortOrder === SortOrder.ASC ? 'asc' : 'desc';
        if (query.sortBy === 'basePrice') return { basePrice: dir };
        if (query.sortBy === 'title') return { title: dir };
        return { createdAt: dir };
      }
    }
  }
}
