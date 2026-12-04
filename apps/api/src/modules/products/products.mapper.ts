import { Prisma, Product, ProductMedia, ProductVariant } from '@prisma/client';
import {
  buildStoragePublicUrl,
  formatOptionalMoney,
  formatRequiredMoney,
  toSafeNullableNumber,
} from '../catalog/catalog.utils';
import {
  ProductCategorySummaryDto,
  ProductDetailDto,
  ProductMediaDto,
  ProductSummaryDto,
  ProductVariantDto,
} from './dto/product-response.dto';

export interface ProductWithRelations extends Product {
  productCategories?: Array<{
    category: {
      id: string;
      name: string;
      slug: string;
      isActive: boolean;
    };
  }>;
  variants?: ProductVariant[];
  media?: ProductMedia[];
  _count?: {
    variants?: number;
  };
}

export function mapVariant(row: ProductVariant): ProductVariantDto {
  return {
    id: row.id,
    storeId: row.storeId,
    productId: row.productId,
    title: row.title,
    sku: row.sku,
    barcode: row.barcode,
    price: formatRequiredMoney(row.price),
    compareAtPrice: formatOptionalMoney(row.compareAtPrice),
    options: (row.options ?? {}) as Record<string, unknown>,
    isDefault: row.isDefault,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapMedia(
  row: ProductMedia,
  supabaseUrl: string | undefined,
  bucket: string,
): ProductMediaDto {
  return {
    id: row.id,
    storeId: row.storeId,
    productId: row.productId,
    storagePath: row.storagePath,
    publicUrl: buildStoragePublicUrl(supabaseUrl, bucket, row.storagePath),
    altText: row.altText,
    mimeType: row.mimeType,
    sizeBytes: toSafeNullableNumber(row.sizeBytes),
    sortOrder: row.sortOrder,
    isPrimary: row.isPrimary,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapCategories(product: ProductWithRelations): ProductCategorySummaryDto[] {
  return (product.productCategories ?? []).map((pc) => ({
    id: pc.category.id,
    name: pc.category.name,
    slug: pc.category.slug,
    isActive: pc.category.isActive,
  }));
}

export function mapProductSummary(
  row: ProductWithRelations,
  supabaseUrl: string | undefined,
  bucket: string,
): ProductSummaryDto {
  const mediaList = row.media ?? [];
  const primary = mediaList.find((m) => m.isPrimary) ?? mediaList[0] ?? null;
  const variantCount = row._count?.variants ?? row.variants?.length ?? 0;

  return {
    id: row.id,
    storeId: row.storeId,
    title: row.title,
    slug: row.slug,
    description: row.description,
    status: row.status,
    basePrice: formatRequiredMoney(row.basePrice),
    compareAtPrice: formatOptionalMoney(row.compareAtPrice),
    currency: row.currency,
    skuPrefix: row.skuPrefix,
    metadata: (row.metadata ?? {}) as Record<string, unknown>,
    primaryMedia: primary ? mapMedia(primary, supabaseUrl, bucket) : null,
    categories: mapCategories(row),
    variantCount,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapProductDetail(
  row: ProductWithRelations,
  supabaseUrl: string | undefined,
  bucket: string,
): ProductDetailDto {
  return {
    ...mapProductSummary(row, supabaseUrl, bucket),
    variants: (row.variants ?? []).map(mapVariant),
    media: (row.media ?? []).map((m) => mapMedia(m, supabaseUrl, bucket)),
  };
}

export function buildJsonMetadata(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export function parseUniqueConstraintTarget(err: unknown): string {
  if (typeof err !== 'object' || err === null || !('meta' in err)) {
    return '';
  }
  const meta = (err as { meta?: Record<string, unknown> }).meta;
  const target = meta?.['target'];
  if (Array.isArray(target)) {
    return target.join(',').toLowerCase();
  }
  return typeof target === 'string' ? target.toLowerCase() : '';
}

export function toDecimalFilterRange(
  minPrice?: string,
  maxPrice?: string,
): Prisma.DecimalFilter | undefined {
  if (!minPrice && !maxPrice) {
    return undefined;
  }
  return {
    ...(minPrice ? { gte: new Prisma.Decimal(minPrice) } : {}),
    ...(maxPrice ? { lte: new Prisma.Decimal(maxPrice) } : {}),
  };
}
