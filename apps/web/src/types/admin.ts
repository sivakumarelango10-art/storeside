import type { CategorySlug, Product } from "@/types/catalog";
import type { DemoOrderRecord } from "@/types/account";
import type { DemoStore } from "@/types/store";

export type AdminSellerStatus =
  | "Demo Active"
  | "Demo Pending"
  | "Demo Suspended";

export interface AdminSellerRecord {
  store: DemoStore;
  status: AdminSellerStatus;
  productCount: number;
  demoOrderCount: number;
  demoRevenueCents: number;
}

export interface AdminCustomerRecord {
  id: string;
  fullName: string;
  email: string;
  mobileNumber: string;
  locationSummary: string;
  orderCount: number;
  totalSpentCents: number;
  recentOrders: DemoOrderRecord[];
  isPrimaryDemoAccount: boolean;
}

export type AdminModerationStatus = "Clear" | "Flagged" | "Hidden (Demo)";

export interface AdminModerationHistoryEntry {
  id: string;
  productId: string;
  productName: string;
  action: AdminModerationStatus;
  reason: string;
  timestamp: string;
}

export interface AdminProductView {
  product: Product;
  moderationStatus: AdminModerationStatus;
  moderationNote?: string;
  listingStatus: "published" | "draft";
}

export interface AdminCrossSellerOrder {
  order: DemoOrderRecord;
  sellersInvolved: string[];
  totalUnits: number;
  isDemoTransaction: true;
}

export type AdminCategoryStatus = "Active" | "Inactive";

export interface AdminCategoryItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  status: AdminCategoryStatus;
  isBuiltIn: boolean;
}

export interface AdminCategoryFormValues {
  name: string;
  slug: string;
  description: string;
  status: AdminCategoryStatus;
}

export interface AdminCategoryFormErrors {
  name?: string;
  slug?: string;
  description?: string;
}

export type AdminActivityEventType =
  | "Seller Added"
  | "Product Created"
  | "Product Updated"
  | "Order Placed"
  | "Demo Moderation Action"
  | "Store Settings Updated"
  | "Category Updated"
  | "Platform Settings Updated";

export interface AdminActivityEvent {
  id: string;
  eventType: AdminActivityEventType;
  description: string;
  timestamp: string;
  entityLabel: string;
  entityType: "Seller" | "Product" | "Order" | "Category" | "Platform";
}

export interface PlatformTrendPoint {
  label: string;
  revenueCents: number;
  ordersCount: number;
  sellersCount: number;
}

export interface PlatformOverviewSummary {
  totalSellers: number;
  activeSellers: number;
  totalCustomers: number;
  totalProducts: number;
  totalOrders: number;
  grossDemoOrderValueCents: number;
}

export interface PlatformSettings {
  platformName: string;
  tagline: string;
  description: string;
  supportEmail: string;
  supportPhone: string;
  headquarters: string;
  freeShippingThresholdDollars: string;
  standardShippingFeeDollars: string;
  featuredCategoriesSummary: string;
  notifyNewSeller: boolean;
  notifyFlaggedProduct: boolean;
  notifyOrderPlaced: boolean;
  demoBannerEnabled: boolean;
}

export interface PlatformSettingsErrors {
  platformName?: string;
  tagline?: string;
  description?: string;
  supportEmail?: string;
  supportPhone?: string;
  headquarters?: string;
  freeShippingThresholdDollars?: string;
  standardShippingFeeDollars?: string;
}

export type BuiltInCategorySlug = Exclude<CategorySlug, "all">;
