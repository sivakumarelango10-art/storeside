import { InventoryMovementReason, ProductStatus, StoreStatus } from '@prisma/client';
import type { PaginationMeta } from '../../../common/dto/pagination-query.dto';

export interface PublicCategorySummaryDto {
  id: string;
  storeId: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  productCount: number;
  children?: PublicCategorySummaryDto[];
}

export interface MerchantCategoryDto {
  id: string;
  storeId: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicStoreSummaryDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  defaultCurrency: string;
  productCount: number;
  createdAt: Date;
}

export interface PublicProductMediaDto {
  id: string;
  url: string;
  storagePath: string;
  altText: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  sortOrder: number;
  isPrimary: boolean;
}

export interface PublicProductVariantDto {
  id: string;
  title: string;
  sku: string;
  price: number;
  compareAtPrice: number | null;
  options: Record<string, unknown>;
  isDefault: boolean;
  availableStock: number | null;
  inStock: boolean;
}

export interface StorefrontProductSummaryDto {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  basePrice: number;
  compareAtPrice: number | null;
  currency: string;
  store: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
  };
  categories: Array<{
    id: string;
    name: string;
    slug: string;
  }>;
  primaryImage: {
    id: string;
    url: string;
    altText: string | null;
  } | null;
  defaultVariantId: string | null;
  availableStock: number | null;
  inStock: boolean;
  createdAt: Date;
}

export interface StorefrontProductDetailDto extends StorefrontProductSummaryDto {
  metadata: Record<string, unknown>;
  media: PublicProductMediaDto[];
  variants: PublicProductVariantDto[];
  relatedProducts: StorefrontProductSummaryDto[];
}

export interface StorefrontStoreDetailResponseDto {
  store: PublicStoreSummaryDto;
  categories: PublicCategorySummaryDto[];
  products: StorefrontProductSummaryDto[];
  productsMeta: PaginationMeta;
}

export interface InventoryMovementDto {
  id: string;
  delta: number;
  reason: InventoryMovementReason;
  referenceType: string | null;
  referenceId: string | null;
  note: string | null;
  actorId: string | null;
  createdAt: Date;
}

export interface MerchantInventoryDto {
  id: string;
  variantId: string;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  trackInventory: boolean;
  isLowStock: boolean;
  updatedAt: Date;
  movements?: InventoryMovementDto[];
}

export interface MerchantVariantDto {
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
  inventory: MerchantInventoryDto | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MerchantProductSummaryDto {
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
  categories: Array<{
    id: string;
    name: string;
    slug: string;
    isActive: boolean;
  }>;
  media: PublicProductMediaDto[];
  variants: MerchantVariantDto[];
  createdAt: Date;
  updatedAt: Date;
}

export interface MediaUploadUrlResponseDto {
  bucket: string;
  storagePath: string;
  signedUrl: string;
  token: string;
  publicUrl: string;
  maxBytes: number;
}

export interface StorePublicVisibilityMeta {
  status: StoreStatus;
}
