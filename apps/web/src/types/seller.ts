import type { CategorySlug } from "@/types/catalog";

export type SellerProductCategory = Exclude<CategorySlug, "all">;

export type SellerProductStatus = "published" | "draft";

export interface SellerProduct {
  id: string;
  slug: string;
  storeSlug: string;
  storeName: string;
  name: string;
  sku: string;
  category: SellerProductCategory;
  categoryLabel: string;
  priceCents: number;
  compareAtCents?: number;
  stockCount: number;
  status: SellerProductStatus;
  shortDescription: string;
  description: string;
  materialNote: string;
  ecoBadge: string;
  imageSrc: string;
  imageAlt: string;
  popularityScore: number;
  createdAt: string;
  updatedAt: string;
}

export interface SellerProductFormValues {
  name: string;
  sku: string;
  category: SellerProductCategory;
  price: string;
  compareAtPrice: string;
  stockCount: string;
  status: SellerProductStatus;
  shortDescription: string;
  description: string;
  materialNote: string;
  ecoBadge: string;
  imageSrc: string;
}

export interface SellerProductFormErrors {
  name?: string;
  sku?: string;
  price?: string;
  compareAtPrice?: string;
  stockCount?: string;
  shortDescription?: string;
  description?: string;
  imageSrc?: string;
}

export interface InventoryAdjustmentRecord {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  storeSlug: string;
  previousQuantity: number;
  delta: number;
  newQuantity: number;
  reason: string;
  adjustedAt: string;
}

export type SellerOrderStatus =
  | "Pending"
  | "Processing"
  | "Packed"
  | "Shipped"
  | "Delivered"
  | "Cancelled";

export interface SellerOrderItem {
  productId: string;
  slug: string;
  name: string;
  sku: string;
  imageSrc: string;
  imageAlt: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

export interface SellerFilteredOrder {
  orderReference: string;
  createdAt: string;
  storeSlug: string;
  status: SellerOrderStatus;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingSummary: string;
  paymentMethodLabel: string;
  sellerItems: SellerOrderItem[];
  sellerItemCount: number;
  sellerSubtotalCents: number;
  isMixedSellerOrder: boolean;
  totalOrderItemsCount: number;
  isSampleOrder: boolean;
}

export interface SampleAnalyticsPoint {
  label: string;
  revenueCents: number;
  ordersCount: number;
}

export interface SellerAnalyticsSummary {
  totalRevenueCents: number;
  totalOrdersCount: number;
  totalProductsCount: number;
  publishedProductsCount: number;
  totalCustomersCount: number;
  lowStockCount: number;
  outOfStockCount: number;
}

export interface EditableStoreSettings {
  name: string;
  description: string;
  logo: string;
  banner: string;
  category: SellerProductCategory;
  location: string;
  contactEmail: string;
  ecoPledge: string;
  aboutIntro: string;
  aboutStory: string;
  sustainabilityHighlights: string[];
  shippingPolicy: string;
  returnsPolicy: string;
  cancellationPolicy: string;
}

export interface StoreSettingsFormErrors {
  name?: string;
  description?: string;
  location?: string;
  contactEmail?: string;
  ecoPledge?: string;
  aboutIntro?: string;
  aboutStory?: string;
  shippingPolicy?: string;
  returnsPolicy?: string;
  cancellationPolicy?: string;
}
