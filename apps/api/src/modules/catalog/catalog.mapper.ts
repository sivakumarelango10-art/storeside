import { InventoryMovementReason, Prisma, ProductStatus } from '@prisma/client';
import type {
  InventoryMovementDto,
  MerchantCategoryDto,
  MerchantInventoryDto,
  MerchantProductSummaryDto,
  MerchantVariantDto,
  PublicCategorySummaryDto,
  PublicProductMediaDto,
  PublicProductVariantDto,
  PublicStoreSummaryDto,
  StorefrontProductDetailDto,
  StorefrontProductSummaryDto,
} from './dto/catalog-response.dto';

export interface RawInventoryItem {
  id: string;
  variantId: string;
  onHand: number;
  reserved: number;
  lowStockThreshold: number;
  trackInventory: boolean;
  updatedAt: Date;
  movements?: Array<{
    id: string;
    delta: number;
    reason: InventoryMovementReason;
    referenceType: string | null;
    referenceId: string | null;
    note: string | null;
    actorId: string | null;
    createdAt: Date;
  }>;
}

export interface RawVariant {
  id: string;
  storeId: string;
  productId: string;
  title: string;
  sku: string;
  barcode: string | null;
  price: Prisma.Decimal | number;
  compareAtPrice: Prisma.Decimal | number | null;
  options: Prisma.JsonValue;
  isDefault: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  inventoryItem?: RawInventoryItem | null;
}

export interface RawMedia {
  id: string;
  storagePath: string;
  altText: string | null;
  mimeType: string | null;
  sizeBytes: bigint | number | null;
  sortOrder: number;
  isPrimary: boolean;
}

export interface RawProductCategory {
  category: {
    id: string;
    name: string;
    slug: string;
    isActive: boolean;
  };
}

export interface RawProductRecord {
  id: string;
  storeId: string;
  title: string;
  slug: string;
  description: string | null;
  status: ProductStatus;
  basePrice: Prisma.Decimal | number;
  compareAtPrice: Prisma.Decimal | number | null;
  currency: string;
  skuPrefix: string | null;
  metadata: Prisma.JsonValue;
  createdAt: Date;
  updatedAt: Date;
  store?: {
    id: string;
    name: string;
    slug: string;
    description?: string | null;
    logoUrl: string | null;
    defaultCurrency?: string;
  };
  productCategories?: RawProductCategory[];
  media?: RawMedia[];
  variants?: RawVariant[];
}

export function decimalToNumber(value: Prisma.Decimal | number | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  return Number(value);
}

function asJsonRecord(value: Prisma.JsonValue): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export function computeVariantStock(inventoryItem?: RawInventoryItem | null): {
  availableStock: number | null;
  inStock: boolean;
} {
  if (!inventoryItem || !inventoryItem.trackInventory) {
    return { availableStock: null, inStock: true };
  }
  const available = Math.max(0, inventoryItem.onHand - inventoryItem.reserved);
  return { availableStock: available, inStock: available > 0 };
}

export function computeProductAggregateStock(variants: readonly RawVariant[] = []): {
  availableStock: number | null;
  inStock: boolean;
  defaultVariantId: string | null;
} {
  const activeVariants = variants.filter((v) => v.isActive);
  const defaultVariant = activeVariants.find((v) => v.isDefault) ?? activeVariants[0] ?? null;

  if (activeVariants.length === 0) {
    return {
      availableStock: null,
      inStock: true,
      defaultVariantId: null,
    };
  }

  const hasUntracked = activeVariants.some(
    (v) => !v.inventoryItem || !v.inventoryItem.trackInventory,
  );
  if (hasUntracked) {
    return {
      availableStock: null,
      inStock: true,
      defaultVariantId: defaultVariant?.id ?? null,
    };
  }

  let total = 0;
  for (const variant of activeVariants) {
    if (variant.inventoryItem) {
      total += Math.max(0, variant.inventoryItem.onHand - variant.inventoryItem.reserved);
    }
  }

  return {
    availableStock: total,
    inStock: total > 0,
    defaultVariantId: defaultVariant?.id ?? null,
  };
}

export function mapMediaItem(
  media: RawMedia,
  resolveUrl: (path: string) => string,
): PublicProductMediaDto {
  return {
    id: media.id,
    url: resolveUrl(media.storagePath),
    storagePath: media.storagePath,
    altText: media.altText,
    mimeType: media.mimeType,
    sizeBytes: media.sizeBytes !== null ? Number(media.sizeBytes) : null,
    sortOrder: media.sortOrder,
    isPrimary: media.isPrimary,
  };
}

export function mapInventoryItem(item: RawInventoryItem): MerchantInventoryDto {
  const available = Math.max(0, item.onHand - item.reserved);
  const movements: InventoryMovementDto[] | undefined = item.movements?.map((m) => ({
    id: m.id,
    delta: m.delta,
    reason: m.reason,
    referenceType: m.referenceType,
    referenceId: m.referenceId,
    note: m.note,
    actorId: m.actorId,
    createdAt: m.createdAt,
  }));

  return {
    id: item.id,
    variantId: item.variantId,
    onHand: item.onHand,
    reserved: item.reserved,
    available,
    lowStockThreshold: item.lowStockThreshold,
    trackInventory: item.trackInventory,
    isLowStock: item.trackInventory && available <= item.lowStockThreshold,
    updatedAt: item.updatedAt,
    ...(movements ? { movements } : {}),
  };
}

export function mapMerchantVariant(variant: RawVariant): MerchantVariantDto {
  return {
    id: variant.id,
    storeId: variant.storeId,
    productId: variant.productId,
    title: variant.title,
    sku: variant.sku,
    barcode: variant.barcode,
    price: Number(variant.price),
    compareAtPrice: decimalToNumber(variant.compareAtPrice),
    options: asJsonRecord(variant.options),
    isDefault: variant.isDefault,
    isActive: variant.isActive,
    inventory: variant.inventoryItem ? mapInventoryItem(variant.inventoryItem) : null,
    createdAt: variant.createdAt,
    updatedAt: variant.updatedAt,
  };
}

export function mapMerchantProduct(
  product: RawProductRecord,
  resolveUrl: (path: string) => string,
): MerchantProductSummaryDto {
  return {
    id: product.id,
    storeId: product.storeId,
    title: product.title,
    slug: product.slug,
    description: product.description,
    status: product.status,
    basePrice: Number(product.basePrice),
    compareAtPrice: decimalToNumber(product.compareAtPrice),
    currency: product.currency,
    skuPrefix: product.skuPrefix,
    metadata: asJsonRecord(product.metadata),
    categories: (product.productCategories ?? []).map((pc) => ({
      id: pc.category.id,
      name: pc.category.name,
      slug: pc.category.slug,
      isActive: pc.category.isActive,
    })),
    media: (product.media ?? []).map((m) => mapMediaItem(m, resolveUrl)),
    variants: (product.variants ?? []).map(mapMerchantVariant),
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

export function mapStorefrontProductSummary(
  product: RawProductRecord,
  resolveUrl: (path: string) => string,
): StorefrontProductSummaryDto {
  const mediaList = product.media ?? [];
  const primary = mediaList.find((m) => m.isPrimary) ?? mediaList[0] ?? null;
  const stock = computeProductAggregateStock(product.variants ?? []);

  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    description: product.description,
    basePrice: Number(product.basePrice),
    compareAtPrice: decimalToNumber(product.compareAtPrice),
    currency: product.currency,
    store: {
      id: product.store?.id ?? product.storeId,
      name: product.store?.name ?? '',
      slug: product.store?.slug ?? '',
      logoUrl: product.store?.logoUrl ?? null,
    },
    categories: (product.productCategories ?? [])
      .filter((pc) => pc.category.isActive)
      .map((pc) => ({
        id: pc.category.id,
        name: pc.category.name,
        slug: pc.category.slug,
      })),
    primaryImage: primary
      ? {
          id: primary.id,
          url: resolveUrl(primary.storagePath),
          altText: primary.altText,
        }
      : null,
    defaultVariantId: stock.defaultVariantId,
    availableStock: stock.availableStock,
    inStock: stock.inStock,
    createdAt: product.createdAt,
  };
}

export function mapStorefrontProductDetail(
  product: RawProductRecord,
  related: readonly RawProductRecord[],
  resolveUrl: (path: string) => string,
): StorefrontProductDetailDto {
  const summary = mapStorefrontProductSummary(product, resolveUrl);
  const activeVariants: PublicProductVariantDto[] = (product.variants ?? [])
    .filter((v) => v.isActive)
    .map((v) => {
      const stock = computeVariantStock(v.inventoryItem);
      return {
        id: v.id,
        title: v.title,
        sku: v.sku,
        price: Number(v.price),
        compareAtPrice: decimalToNumber(v.compareAtPrice),
        options: asJsonRecord(v.options),
        isDefault: v.isDefault,
        availableStock: stock.availableStock,
        inStock: stock.inStock,
      };
    });

  return {
    ...summary,
    metadata: asJsonRecord(product.metadata),
    media: (product.media ?? []).map((m) => mapMediaItem(m, resolveUrl)),
    variants: activeVariants,
    relatedProducts: related.map((item) => mapStorefrontProductSummary(item, resolveUrl)),
  };
}

export function buildPublicCategoryTree(
  rows: Array<{
    id: string;
    storeId: string;
    parentId: string | null;
    name: string;
    slug: string;
    description: string | null;
    sortOrder: number;
    productCount: number;
  }>,
): PublicCategorySummaryDto[] {
  const nodes = new Map<string, PublicCategorySummaryDto>();
  for (const row of rows) {
    nodes.set(row.id, {
      id: row.id,
      storeId: row.storeId,
      parentId: row.parentId,
      name: row.name,
      slug: row.slug,
      description: row.description,
      sortOrder: row.sortOrder,
      productCount: row.productCount,
      children: [],
    });
  }

  const roots: PublicCategorySummaryDto[] = [];
  for (const node of nodes.values()) {
    if (node.parentId && nodes.has(node.parentId) && node.parentId !== node.id) {
      nodes.get(node.parentId)!.children!.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
}

export function mapMerchantCategory(row: {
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
  _count?: { productCategories?: number };
}): MerchantCategoryDto {
  return {
    id: row.id,
    storeId: row.storeId,
    parentId: row.parentId,
    name: row.name,
    slug: row.slug,
    description: row.description,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    productCount: row._count?.productCategories ?? 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapPublicStore(row: {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  defaultCurrency: string;
  createdAt: Date;
  _count?: { products?: number };
}): PublicStoreSummaryDto {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    logoUrl: row.logoUrl,
    defaultCurrency: row.defaultCurrency,
    productCount: row._count?.products ?? 0,
    createdAt: row.createdAt,
  };
}
