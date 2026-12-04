import { apiClient, ApiClientError } from "@/lib/api-client";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  AdjustInventoryInput,
  AllowedProductMediaMimeType,
  CreateCategoryInput,
  CreateMediaUploadUrlInput,
  CreateProductInput,
  CreateVariantInput,
  ListMerchantProductsQuery,
  ListStorefrontProductsQuery,
  ListStorefrontStoresQuery,
  MediaUploadUrlResponse,
  MerchantCategory,
  MerchantInventory,
  MerchantProductSummary,
  MerchantVariant,
  PaginationMeta,
  PublicCategorySummary,
  PublicProductMedia,
  PublicStoreSummary,
  RegisterProductMediaInput,
  StorefrontProductDetail,
  StorefrontProductSummary,
  StorefrontStoreDetailResponse,
  UpdateCategoryInput,
  UpdateInventorySettingsInput,
  UpdateProductInput,
  UpdateProductMediaInput,
  UpdateVariantInput,
} from "@/types/api";

export const ALLOWED_MEDIA_MIME_TYPES: readonly AllowedProductMediaMimeType[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

export const MAX_MEDIA_SIZE_BYTES = 5 * 1024 * 1024; // 5 MiB

// ============================================================================
// Public Storefront Endpoints (no auth required)
// ============================================================================

export function listStorefrontProducts(
  query: ListStorefrontProductsQuery = {},
  signal?: AbortSignal
): Promise<{ items: StorefrontProductSummary[]; meta: PaginationMeta }> {
  return apiClient.getPaginated<StorefrontProductSummary>(
    "/storefront/products",
    {
      query: { ...query },
      signal,
    }
  );
}

export function getStorefrontProductBySlug(
  slug: string,
  storeSlug?: string,
  signal?: AbortSignal
): Promise<StorefrontProductDetail> {
  return apiClient.get<StorefrontProductDetail>(
    `/storefront/products/${encodeURIComponent(slug)}`,
    {
      query: storeSlug ? { storeSlug } : undefined,
      signal,
    }
  );
}

export function listStorefrontCategories(
  query: { storeId?: string; storeSlug?: string } = {},
  signal?: AbortSignal
): Promise<PublicCategorySummary[]> {
  return apiClient.get<PublicCategorySummary[]>("/storefront/categories", {
    query: { ...query },
    signal,
  });
}

export function listStorefrontStores(
  query: ListStorefrontStoresQuery = {},
  signal?: AbortSignal
): Promise<{ items: PublicStoreSummary[]; meta: PaginationMeta }> {
  return apiClient.getPaginated<PublicStoreSummary>("/storefront/stores", {
    query: { ...query },
    signal,
  });
}

export function getStorefrontStoreByHandle(
  handle: string,
  query: ListStorefrontProductsQuery = {},
  signal?: AbortSignal
): Promise<StorefrontStoreDetailResponse> {
  return apiClient.get<StorefrontStoreDetailResponse>(
    `/storefront/stores/${encodeURIComponent(handle)}`,
    {
      query: { ...query },
      signal,
    }
  );
}

// ============================================================================
// Merchant Category Endpoints
// ============================================================================

export function listMerchantCategories(
  accessToken: string,
  storeId: string,
  signal?: AbortSignal
): Promise<MerchantCategory[]> {
  return apiClient.get<MerchantCategory[]>(
    `/stores/${encodeURIComponent(storeId)}/categories`,
    { accessToken, signal }
  );
}

export function createMerchantCategory(
  accessToken: string,
  storeId: string,
  payload: CreateCategoryInput,
  signal?: AbortSignal
): Promise<MerchantCategory> {
  return apiClient.post<MerchantCategory>(
    `/stores/${encodeURIComponent(storeId)}/categories`,
    payload,
    { accessToken, signal }
  );
}

export function updateMerchantCategory(
  accessToken: string,
  storeId: string,
  categoryId: string,
  payload: UpdateCategoryInput,
  signal?: AbortSignal
): Promise<MerchantCategory> {
  return apiClient.patch<MerchantCategory>(
    `/stores/${encodeURIComponent(storeId)}/categories/${encodeURIComponent(categoryId)}`,
    payload,
    { accessToken, signal }
  );
}

export function deleteMerchantCategory(
  accessToken: string,
  storeId: string,
  categoryId: string,
  signal?: AbortSignal
): Promise<{ deletedCategoryId: string }> {
  return apiClient.delete<{ deletedCategoryId: string }>(
    `/stores/${encodeURIComponent(storeId)}/categories/${encodeURIComponent(categoryId)}`,
    { accessToken, signal }
  );
}

// ============================================================================
// Merchant Product Endpoints
// ============================================================================

export function listMerchantProducts(
  accessToken: string,
  storeId: string,
  query: ListMerchantProductsQuery = {},
  signal?: AbortSignal
): Promise<{ items: MerchantProductSummary[]; meta: PaginationMeta }> {
  return apiClient.getPaginated<MerchantProductSummary>(
    `/stores/${encodeURIComponent(storeId)}/products`,
    {
      accessToken,
      query: { ...query },
      signal,
    }
  );
}

export function getMerchantProduct(
  accessToken: string,
  storeId: string,
  productId: string,
  signal?: AbortSignal
): Promise<MerchantProductSummary> {
  return apiClient.get<MerchantProductSummary>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}`,
    { accessToken, signal }
  );
}

export function createMerchantProduct(
  accessToken: string,
  storeId: string,
  payload: CreateProductInput,
  signal?: AbortSignal
): Promise<MerchantProductSummary> {
  return apiClient.post<MerchantProductSummary>(
    `/stores/${encodeURIComponent(storeId)}/products`,
    payload,
    { accessToken, signal }
  );
}

export function updateMerchantProduct(
  accessToken: string,
  storeId: string,
  productId: string,
  payload: UpdateProductInput,
  signal?: AbortSignal
): Promise<MerchantProductSummary> {
  return apiClient.patch<MerchantProductSummary>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}`,
    payload,
    { accessToken, signal }
  );
}

export function deleteMerchantProduct(
  accessToken: string,
  storeId: string,
  productId: string,
  signal?: AbortSignal
): Promise<{ deletedProductId: string; deletedAt: string }> {
  return apiClient.delete<{ deletedProductId: string; deletedAt: string }>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}`,
    { accessToken, signal }
  );
}

// ============================================================================
// Merchant Variant & Inventory Endpoints
// ============================================================================

export function createProductVariant(
  accessToken: string,
  storeId: string,
  productId: string,
  payload: CreateVariantInput,
  signal?: AbortSignal
): Promise<MerchantVariant> {
  return apiClient.post<MerchantVariant>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/variants`,
    payload,
    { accessToken, signal }
  );
}

export function updateProductVariant(
  accessToken: string,
  storeId: string,
  productId: string,
  variantId: string,
  payload: UpdateVariantInput,
  signal?: AbortSignal
): Promise<MerchantVariant> {
  return apiClient.patch<MerchantVariant>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}`,
    payload,
    { accessToken, signal }
  );
}

export function deleteProductVariant(
  accessToken: string,
  storeId: string,
  productId: string,
  variantId: string,
  signal?: AbortSignal
): Promise<{ deletedVariantId: string }> {
  return apiClient.delete<{ deletedVariantId: string }>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}`,
    { accessToken, signal }
  );
}

export function getVariantInventory(
  accessToken: string,
  storeId: string,
  productId: string,
  variantId: string,
  signal?: AbortSignal
): Promise<MerchantInventory> {
  return apiClient.get<MerchantInventory>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}/inventory`,
    { accessToken, signal }
  );
}

export function adjustVariantInventory(
  accessToken: string,
  storeId: string,
  productId: string,
  variantId: string,
  payload: AdjustInventoryInput,
  signal?: AbortSignal
): Promise<MerchantInventory> {
  return apiClient.post<MerchantInventory>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}/inventory/adjust`,
    payload,
    { accessToken, signal }
  );
}

export function updateVariantInventorySettings(
  accessToken: string,
  storeId: string,
  productId: string,
  variantId: string,
  payload: UpdateInventorySettingsInput,
  signal?: AbortSignal
): Promise<MerchantInventory> {
  return apiClient.patch<MerchantInventory>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}/inventory`,
    payload,
    { accessToken, signal }
  );
}

// ============================================================================
// Merchant Product Media Endpoints & Signed Upload Orchestrator
// ============================================================================

export function createProductMediaUploadUrl(
  accessToken: string,
  storeId: string,
  productId: string,
  payload: CreateMediaUploadUrlInput,
  signal?: AbortSignal
): Promise<MediaUploadUrlResponse> {
  return apiClient.post<MediaUploadUrlResponse>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/media/upload-url`,
    payload,
    { accessToken, signal }
  );
}

export function registerProductMedia(
  accessToken: string,
  storeId: string,
  productId: string,
  payload: RegisterProductMediaInput,
  signal?: AbortSignal
): Promise<PublicProductMedia> {
  return apiClient.post<PublicProductMedia>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/media`,
    payload,
    { accessToken, signal }
  );
}

export function updateProductMedia(
  accessToken: string,
  storeId: string,
  productId: string,
  mediaId: string,
  payload: UpdateProductMediaInput,
  signal?: AbortSignal
): Promise<PublicProductMedia> {
  return apiClient.patch<PublicProductMedia>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/media/${encodeURIComponent(mediaId)}`,
    payload,
    { accessToken, signal }
  );
}

export function deleteProductMedia(
  accessToken: string,
  storeId: string,
  productId: string,
  mediaId: string,
  signal?: AbortSignal
): Promise<{ deletedMediaId: string }> {
  return apiClient.delete<{ deletedMediaId: string }>(
    `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/media/${encodeURIComponent(mediaId)}`,
    { accessToken, signal }
  );
}

export async function uploadProductImageFile(params: {
  accessToken: string;
  storeId: string;
  productId: string;
  file: File;
  altText?: string;
  isPrimary?: boolean;
  sortOrder?: number;
  onStageChange?: (stage: "signing" | "uploading" | "registering") => void;
}): Promise<PublicProductMedia> {
  const {
    accessToken,
    storeId,
    productId,
    file,
    altText,
    isPrimary = false,
    sortOrder = 0,
    onStageChange,
  } = params;

  const mimeType = file.type.toLowerCase();
  if (
    !ALLOWED_MEDIA_MIME_TYPES.includes(mimeType as AllowedProductMediaMimeType)
  ) {
    throw new ApiClientError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Only JPEG, PNG, and WebP images are supported.",
    });
  }

  if (file.size <= 0 || file.size > MAX_MEDIA_SIZE_BYTES) {
    throw new ApiClientError({
      status: 400,
      code: "PAYLOAD_TOO_LARGE",
      message: "Image size must be between 1 byte and 5 MB.",
    });
  }

  onStageChange?.("signing");
  const signed = await createProductMediaUploadUrl(
    accessToken,
    storeId,
    productId,
    {
      fileName: file.name || "product-image.jpg",
      mimeType: mimeType as AllowedProductMediaMimeType,
      sizeBytes: file.size,
    }
  );

  onStageChange?.("uploading");
  const supabase = getSupabaseBrowserClient();
  const { error: uploadError } = await supabase.storage
    .from(signed.bucket)
    .uploadToSignedUrl(signed.storagePath, signed.token, file, {
      contentType: mimeType,
    });

  if (uploadError) {
    throw new ApiClientError({
      status: 500,
      code: "STORAGE_UPLOAD_FAILED",
      message: uploadError.message || "Failed to upload image to storage.",
    });
  }

  onStageChange?.("registering");
  return registerProductMedia(accessToken, storeId, productId, {
    storagePath: signed.storagePath,
    mimeType: mimeType as AllowedProductMediaMimeType,
    sizeBytes: file.size,
    ...(altText?.trim() ? { altText: altText.trim() } : {}),
    isPrimary,
    sortOrder,
  });
}
