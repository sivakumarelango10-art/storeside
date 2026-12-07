/**
 * Typed DTO contracts aligned with the StoreSide NestJS backend (`/api/v1`).
 */

export type PlatformRole = "user" | "super_admin";
export type StoreRole = "owner" | "manager" | "staff";
export type StoreStatus = "active" | "suspended" | "archived";
export type MemberStatus = "invited" | "active" | "suspended";
export type SubscriptionStatus =
  | "pending"
  | "active"
  | "past_due"
  | "cancelled"
  | "expired";

export interface ApiErrorDetail {
  field: string;
  issue: string;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: ApiErrorDetail[];
  requestId?: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiEnvelope<T> {
  data: T;
}

export interface PaginatedApiEnvelope<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface StoreMembershipSummary {
  storeId: string;
  storeName: string;
  storeSlug: string;
  storeStatus: StoreStatus;
  role: StoreRole;
  permissions: string[];
}

export interface AuthProfile {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  platformRole: PlatformRole;
  isActive: boolean;
  memberships: StoreMembershipSummary[];
}

export interface SyncUserInput {
  fullName?: string;
  avatarUrl?: string;
}

export interface UpdateProfileInput {
  fullName?: string | null;
  avatarUrl?: string | null;
}

export interface StoreEntitlement {
  key: string;
  limitValue: number | null;
  featureEnabled: boolean;
}

export interface StoreSubscriptionSummary {
  id: string;
  status: SubscriptionStatus;
  planCode: string;
  planName: string;
  entitlements: StoreEntitlement[];
}

export interface StoreSummary {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  status: StoreStatus;
  defaultCurrency: string;
  timezone: string;
  settings: Record<string, unknown>;
  myRole: StoreRole;
  myPermissions: string[];
  subscription?: StoreSubscriptionSummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateStoreInput {
  name: string;
  slug: string;
  description?: string;
  logoUrl?: string;
  defaultCurrency?: string;
  timezone?: string;
  settings?: Record<string, unknown>;
}

export interface UpdateStoreInput {
  name?: string;
  description?: string | null;
  logoUrl?: string | null;
  defaultCurrency?: string;
  timezone?: string;
  settings?: Record<string, unknown>;
}

export interface ListStoresQuery {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  status?: "active" | "suspended";
  role?: StoreRole;
  search?: string;
}

export interface StaffUserSummary {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
}

export interface StaffMember {
  id: string;
  storeId: string;
  userId: string;
  role: StoreRole;
  permissions: string[];
  effectivePermissions: string[];
  status: MemberStatus;
  invitedById: string | null;
  invitedAt: string | null;
  joinedAt: string | null;
  user: StaffUserSummary;
  createdAt: string;
  updatedAt: string;
}

export interface PendingInvitation {
  memberId: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
  storeStatus: StoreStatus;
  role: StoreRole;
  effectivePermissions: string[];
  invitedAt: string | null;
}

export interface InviteStaffInput {
  email: string;
  role?: StoreRole;
  permissions?: string[];
}

export interface UpdateStaffMemberInput {
  role?: StoreRole;
  permissions?: string[];
  status?: "active" | "suspended";
}

export interface ListStaffQuery {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  status?: MemberStatus;
  role?: StoreRole;
  search?: string;
}

export interface RemoveStaffResult {
  removedMemberId: string;
  revokedInvitation: boolean;
}

export interface DeclineInvitationResult {
  declinedMemberId: string;
}

// ============================================================================
// Phase 2 Catalog & Storefront Contracts
// ============================================================================

export type ProductStatus = "draft" | "active" | "archived";

export type InventoryMovementReason =
  | "initial"
  | "restock"
  | "adjustment"
  | "reservation"
  | "release"
  | "sale"
  | "return";

export type StorefrontProductSort =
  | "popular"
  | "newest"
  | "price-asc"
  | "price-desc";

export interface PublicCategorySummary {
  id: string;
  storeId: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  productCount: number;
  children?: PublicCategorySummary[];
}

export interface MerchantCategory {
  id: string;
  storeId: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCategoryInput {
  name: string;
  slug: string;
  description?: string;
  parentId?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}

export interface UpdateCategoryInput {
  name?: string;
  slug?: string;
  description?: string | null;
  parentId?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}

export interface PublicStoreSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  defaultCurrency: string;
  productCount: number;
  createdAt: string;
}

export interface PublicProductMedia {
  id: string;
  url: string;
  storagePath: string;
  altText: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  sortOrder: number;
  isPrimary: boolean;
}

export interface PublicProductVariant {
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

export interface StorefrontProductSummary {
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
  createdAt: string;
}

export interface StorefrontProductDetail extends StorefrontProductSummary {
  metadata: Record<string, unknown>;
  media: PublicProductMedia[];
  variants: PublicProductVariant[];
  relatedProducts: StorefrontProductSummary[];
}

export interface StorefrontStoreDetailResponse {
  store: PublicStoreSummary;
  categories: PublicCategorySummary[];
  products: StorefrontProductSummary[];
  productsMeta: PaginationMeta;
}

export interface ListStorefrontProductsQuery {
  page?: number;
  limit?: number;
  q?: string;
  categoryId?: string;
  categorySlug?: string;
  storeId?: string;
  storeSlug?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  sort?: StorefrontProductSort;
}

export interface ListStorefrontStoresQuery {
  page?: number;
  limit?: number;
  q?: string;
  categoryId?: string;
  categorySlug?: string;
}

export interface InventoryMovement {
  id: string;
  delta: number;
  reason: InventoryMovementReason;
  referenceType: string | null;
  referenceId: string | null;
  note: string | null;
  actorId: string | null;
  createdAt: string;
}

export interface MerchantInventory {
  id: string;
  variantId: string;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  trackInventory: boolean;
  isLowStock: boolean;
  updatedAt: string;
  movements?: InventoryMovement[];
}

export interface MerchantVariant {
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
  inventory: MerchantInventory | null;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantProductSummary {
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
  media: PublicProductMedia[];
  variants: MerchantVariant[];
  createdAt: string;
  updatedAt: string;
}

export interface InitialVariantInput {
  title: string;
  sku: string;
  barcode?: string;
  price: number;
  compareAtPrice?: number | null;
  options?: Record<string, unknown>;
  initialStock?: number;
  lowStockThreshold?: number;
  trackInventory?: boolean;
}

export interface CreateProductInput {
  title: string;
  slug: string;
  description?: string;
  status?: ProductStatus;
  basePrice: number;
  compareAtPrice?: number | null;
  currency?: string;
  skuPrefix?: string;
  metadata?: Record<string, unknown>;
  categoryIds?: string[];
  initialVariant?: InitialVariantInput;
}

export interface UpdateProductInput {
  title?: string;
  slug?: string;
  description?: string | null;
  status?: ProductStatus;
  basePrice?: number;
  compareAtPrice?: number | null;
  currency?: string;
  skuPrefix?: string | null;
  metadata?: Record<string, unknown>;
  categoryIds?: string[];
}

export interface ListMerchantProductsQuery {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  status?: ProductStatus;
  categoryId?: string;
  search?: string;
}

export interface CreateVariantInput {
  title: string;
  sku: string;
  barcode?: string;
  price: number;
  compareAtPrice?: number | null;
  options?: Record<string, unknown>;
  isDefault?: boolean;
  isActive?: boolean;
  initialStock?: number;
  lowStockThreshold?: number;
  trackInventory?: boolean;
}

export interface UpdateVariantInput {
  title?: string;
  sku?: string;
  barcode?: string | null;
  price?: number;
  compareAtPrice?: number | null;
  options?: Record<string, unknown>;
  isDefault?: boolean;
  isActive?: boolean;
}

export interface AdjustInventoryInput {
  delta: number;
  reason: "initial" | "restock" | "adjustment" | "return";
  note?: string;
}

export interface UpdateInventorySettingsInput {
  lowStockThreshold?: number;
  trackInventory?: boolean;
}

export type AllowedProductMediaMimeType =
  | "image/jpeg"
  | "image/png"
  | "image/webp";

export interface CreateMediaUploadUrlInput {
  fileName: string;
  mimeType: AllowedProductMediaMimeType;
  sizeBytes: number;
}

export interface MediaUploadUrlResponse {
  bucket: string;
  storagePath: string;
  signedUrl: string;
  token: string;
  publicUrl: string;
  maxBytes: number;
}

export interface RegisterProductMediaInput {
  storagePath: string;
  altText?: string;
  mimeType: AllowedProductMediaMimeType;
  sizeBytes: number;
  sortOrder?: number;
  isPrimary?: boolean;
}

export interface UpdateProductMediaInput {
  altText?: string | null;
  sortOrder?: number;
  isPrimary?: boolean;
}


// ============================================================================
// Phase 4: Cart, Addresses, Checkout, Orders & Demo Payments/Refunds DTOs
// ============================================================================

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "refunded";

export type PaymentStatus =
  | "unpaid"
  | "pending"
  | "paid"
  | "partially_refunded"
  | "refunded"
  | "failed";

export type DisplayPaymentStatus =
  | "unpaid"
  | "pending"
  | "successful"
  | "failed"
  | "refund_pending"
  | "refunded"
  | "partially_refunded";

export type RefundStatus = "pending" | "succeeded" | "failed";

export type ShipmentStatus =
  | "pending"
  | "label_created"
  | "in_transit"
  | "delivered"
  | "returned"
  | "cancelled";

export type CartItemAvailabilityStatus =
  | "in_stock"
  | "low_stock"
  | "insufficient_stock"
  | "out_of_stock"
  | "unavailable";

export interface CartLineItem {
  id: string;
  cartId: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
  productId: string;
  productTitle: string;
  productSlug: string;
  variantId: string;
  variantTitle: string;
  sku: string;
  imageUrl: string | null;
  imageAlt: string | null;
  quantity: number;
  unitPrice: number;
  compareAtPrice: number | null;
  lineTotal: number;
  currency: string;
  inStock: boolean;
  availableStock: number | null;
  maxQuantity: number;
  isAvailable: boolean;
  availabilityStatus: CartItemAvailabilityStatus;
  blockingReason: string | null;
}

export interface CartStoreGroup {
  cartId: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
  currency: string;
  itemCount: number;
  subtotal: number;
  items: CartLineItem[];
}

export interface CartWarning {
  variantId?: string;
  code: string;
  message: string;
}

export interface ServerCartResponse {
  stores: CartStoreGroup[];
  items: CartLineItem[];
  totalQuantity: number;
  subtotal: number;
  currency: string;
  hasBlockingIssues: boolean;
  warnings: CartWarning[];
}

export interface UserAddress {
  id: string;
  userId: string;
  label: string | null;
  recipientName: string;
  phone: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  countryCode: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SaveAddressInput {
  label?: string | null;
  recipientName: string;
  phone?: string | null;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postalCode: string;
  countryCode?: string;
  isDefault?: boolean;
}

export interface CheckoutPreviewItem {
  cartItemId: string;
  productId: string;
  productTitle: string;
  productSlug: string;
  variantId: string;
  variantTitle: string;
  sku: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  currency: string;
  inStock: boolean;
  availableStock: number | null;
  isAvailable: boolean;
  blockingReason: string | null;
}

export interface CheckoutPreviewStoreGroup {
  storeId: string;
  storeName: string;
  storeSlug: string;
  currency: string;
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxTotal: number;
  grandTotal: number;
  items: CheckoutPreviewItem[];
}

export interface CheckoutPreviewResponse {
  stores: CheckoutPreviewStoreGroup[];
  currency: string;
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxTotal: number;
  grandTotal: number;
  freeShippingThreshold: number;
  taxRate: number;
  canCheckout: boolean;
  blockingIssues: string[];
  isSimulatedDemo: boolean;
  demoDisclaimer: string;
}

export type DemoPaymentOutcome = "successful" | "pending" | "failed";

export interface SubmitCheckoutInput {
  idempotencyKey: string;
  addressId?: string;
  address?: SaveAddressInput;
  saveAddress?: boolean;
  storeId?: string;
  notes?: string;
  demoPaymentOutcome?: DemoPaymentOutcome;
}

export interface OrderItemView {
  id: string;
  productId: string | null;
  variantId: string | null;
  productTitle: string;
  variantTitle: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderAddressView {
  type: "shipping" | "billing";
  recipientName: string;
  phone: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  countryCode: string;
}

export interface OrderPaymentView {
  id: string;
  provider: string;
  providerPaymentId: string | null;
  amount: number;
  currency: string;
  status: PaymentStatus;
  displayStatus: DisplayPaymentStatus;
  isSimulatedDemo: boolean;
  disclaimer: string;
  createdAt: string;
}

export interface OrderRefundView {
  id: string;
  paymentId: string;
  providerRefundId: string | null;
  amount: number;
  currency: string;
  reason: string | null;
  status: RefundStatus;
  displayStatus: "refund_pending" | "refunded" | "failed";
  isSimulatedDemo: boolean;
  disclaimer: string;
  completedAt: string | null;
  createdAt: string;
}

export interface OrderStatusHistoryView {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actorType: string;
  reason: string | null;
  createdAt: string;
}

export interface OrderShipmentView {
  id: string;
  carrier: string | null;
  trackingNumber: string | null;
  status: ShipmentStatus;
  shippedAt: string | null;
  deliveredAt: string | null;
}

export interface OrderSummary {
  id: string;
  orderNumber: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  displayPaymentStatus: DisplayPaymentStatus;
  refundStatus: RefundStatus | null;
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxTotal: number;
  grandTotal: number;
  currency: string;
  itemCount: number;
  itemsPreview: OrderItemView[];
  canCancel: boolean;
  isSimulatedDemo: boolean;
  placedAt: string;
  cancelledAt: string | null;
  deliveredAt: string | null;
  refundedAt: string | null;
}

export interface OrderDetail extends OrderSummary {
  notes: string | null;
  cancellationReason: string | null;
  allowedNextStatuses: OrderStatus[];
  items: OrderItemView[];
  shippingAddress: OrderAddressView | null;
  payment: OrderPaymentView | null;
  refund: OrderRefundView | null;
  shipments: OrderShipmentView[];
  statusHistory: OrderStatusHistoryView[];
  demoDisclaimer: string;
}

export interface CheckoutSubmitResponse {
  idempotentReplay: boolean;
  orders: OrderDetail[];
  grandTotal: number;
  currency: string;
  isSimulatedDemo: boolean;
  demoDisclaimer: string;
}

// ============================================================================
// Phase 5: Platform Admin & Merchant Operations
// ============================================================================

export interface AdminEntitlement {
  id: string;
  key: string;
  limitValue: number | null;
  featureEnabled: boolean;
}

export interface AdminPlan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  priceMonthly: number;
  priceYearly: number | null;
  currency: string;
  isActive: boolean;
  activeSubscriptionCount: number;
  totalSubscriptionCount: number;
  entitlements: AdminEntitlement[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminEntitlementInput {
  key: string;
  limitValue?: number | null;
  featureEnabled: boolean;
}

export interface CreateAdminPlanInput {
  code: string;
  name: string;
  description?: string | null;
  priceMonthly: number;
  priceYearly?: number | null;
  currency?: string;
  isActive?: boolean;
  entitlements?: AdminEntitlementInput[];
}

export interface UpdateAdminPlanInput {
  name?: string;
  description?: string | null;
  priceMonthly?: number;
  priceYearly?: number | null;
  currency?: string;
  isActive?: boolean;
  entitlements?: AdminEntitlementInput[];
}

export interface AdminSubscription {
  id: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
  storeStatus: StoreStatus;
  planId: string;
  planCode: string;
  planName: string;
  planCurrency: string;
  planPriceMonthly: number;
  status: SubscriptionStatus;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  cancelledAt: string | null;
  entitlements: AdminEntitlement[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateAdminSubscriptionInput {
  storeId: string;
  planId: string;
  status?: SubscriptionStatus;
  currentPeriodStart?: string;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  reason?: string;
}

export interface UpdateAdminSubscriptionInput {
  planId?: string;
  status?: SubscriptionStatus;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  reason?: string;
}

export interface AdminStoreSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  status: StoreStatus;
  defaultCurrency: string;
  timezone: string;
  owner: {
    id: string;
    email: string;
    fullName: string | null;
    isActive: boolean;
  };
  memberCount: number;
  productCount: number;
  orderCount: number;
  currentSubscription: {
    id: string;
    status: SubscriptionStatus;
    planId: string;
    planCode: string;
    planName: string;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminStoreDetail extends AdminStoreSummary {
  members: Array<{
    id: string;
    userId: string;
    email: string;
    fullName: string | null;
    role: StoreRole;
    status: MemberStatus;
    userIsActive: boolean;
    userPlatformRole: PlatformRole;
    joinedAt: string | null;
    invitedAt: string | null;
  }>;
  subscriptions: Array<{
    id: string;
    status: SubscriptionStatus;
    planId: string;
    planCode: string;
    planName: string;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    cancelledAt: string | null;
    entitlements: AdminEntitlement[];
    createdAt: string;
  }>;
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    grandTotal: number;
    currency: string;
    placedAt: string;
  }>;
  recentAuditLogs: AdminAuditLogItem[];
}

export interface AdminUserSummary {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  platformRole: PlatformRole;
  isActive: boolean;
  storeCount: number;
  ownedStoreCount: number;
  orderCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserDetail extends AdminUserSummary {
  memberships: Array<{
    id: string;
    storeId: string;
    storeName: string;
    storeSlug: string;
    storeStatus: StoreStatus;
    role: StoreRole;
    status: MemberStatus;
    joinedAt: string | null;
    createdAt: string;
  }>;
  recentAuditLogs: AdminAuditLogItem[];
}

export interface AdminAuditLogItem {
  id: string;
  storeId: string | null;
  storeName: string | null;
  storeSlug: string | null;
  actorId: string | null;
  actorEmail: string | null;
  actorFullName: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AdminDashboardView {
  metrics: {
    totalUsers: number;
    activeUsers: number;
    suspendedUsers: number;
    superAdmins: number;
    totalStores: number;
    activeStores: number;
    suspendedStores: number;
    archivedStores: number;
    totalProducts: number;
    publishedProducts: number;
    totalOrders: number;
    activeSubscriptions: number;
    totalPlans: number;
  };
  ordersByStatus: Record<OrderStatus, number>;
  subscriptionsByStatus: Record<SubscriptionStatus, number>;
  revenueSummary: {
    collectedRealRevenue: number;
    simulatedDemoPaidTotal: number;
    simulatedDemoRefundedTotal: number;
    simulatedDemoOrderCount: number;
    currencyBreakdown: Array<{
      currency: string;
      simulatedDemoTotal: number;
      orderCount: number;
    }>;
    disclaimer: string;
  };
  recentStores: AdminStoreSummary[];
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    storeId: string;
    storeName: string;
    storeSlug: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    grandTotal: number;
    currency: string;
    isSimulatedDemo: boolean;
    placedAt: string;
  }>;
  recentAuditLogs: AdminAuditLogItem[];
}

// ============================================================================
// Phase 2 Stage 2: Payments, Merchant Refunds & Admin Payment Observability
// ============================================================================

export interface PaymentEventLedgerItem {
  id: string;
  storeId: string;
  paymentId: string;
  providerEventId: string | null;
  eventType: string;
  payload: Record<string, unknown> | null;
  createdAt: string;
}

export interface RefundRecordView {
  id: string;
  storeId: string;
  orderId: string | null;
  paymentId: string;
  checkoutSessionId: string | null;
  provider: string;
  providerRefundId: string | null;
  providerAttemptState: string | null;
  amount: number;
  currency: string;
  reason: string | null;
  idempotencyKey: string | null;
  status: RefundStatus;
  failureReason: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecordWithLedger {
  id: string;
  storeId: string;
  orderId: string | null;
  checkoutSessionId: string | null;
  provider: string;
  providerPaymentId: string | null;
  idempotencyKey: string | null;
  amount: number;
  verifiedCapturedAmount: number | null;
  verifiedCaptureSource: string | null;
  verifiedCapturedAt: string | null;
  currency: string;
  status: PaymentStatus;
  failureReason?: string | null;
  rawMetadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  events: PaymentEventLedgerItem[];
  refunds: RefundRecordView[];
}

export interface InitiatePaymentInput {
  storeId: string;
  checkoutSessionId: string;
  orderId?: string;
  provider: string;
  idempotencyKey: string;
  amount: number;
  currency: string;
  demoOutcome?: DemoPaymentOutcome;
}

export interface InitiatePaymentResult {
  payment: {
    id: string;
    storeId: string;
    orderId: string | null;
    checkoutSessionId: string | null;
    provider: string;
    providerPaymentId: string | null;
    amount: number;
    currency: string;
    status: PaymentStatus;
    createdAt: string;
  };
  idempotentReplay: boolean;
  outboxEventId: string | null;
}

export interface CreateMerchantRefundInput {
  paymentId?: string;
  amount: number;
  currency?: string;
  idempotencyKey: string;
  reason?: string;
}

export interface CreateMerchantRefundResult {
  refund: RefundRecordView;
  idempotentReplay: boolean;
  outboxEventId: string | null;
}

export type WebhookIssueStatusFilter =
  | "all_issues"
  | "unmatched_pending"
  | "retry_scheduled"
  | "rejected"
  | "dead_lettered";

export interface AdminWebhookIssueSummary {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  status: string;
  processingOutcome: string | null;
  attempts: number;
  lastError: string | null;
  failureReason: string | null;
  providerPaymentId: string | null;
  matchedPaymentId: string | null;
  matchedRefundId: string | null;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  rejectedAt: string | null;
  deadLetteredAt: string | null;
  createdAt: string;
}

export interface AdminPaymentObservabilitySnapshot {
  generatedAt: string;
  thresholds: {
    paymentStalePendingMs: number;
    refundStalePendingMs: number;
  };
  stuckPendingPaymentsCount: number;
  stuckPendingRefundsCount: number;
  unprocessedWebhooksCount: number;
  webhookRecovery: {
    unmatchedPendingCount: number;
    retryScheduledCount: number;
    rejectedCount: number;
    deadLetteredCount: number;
  };
  recentWebhookIssues: AdminWebhookIssueSummary[];
  outbox: {
    pendingCount: number;
    processingCount: number;
    deadLetteredCount: number;
    staleLeaseCount: number;
    processedLast24hCount?: number;
  };
  recentDeadLetterEvents: Array<{
    id: string;
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    attempts: number;
    lastError: string | null;
    deadLetteredAt: string | null;
  }>;
  reconciliation: {
    lastSuccessfulAt: string | null;
    lastDurationMs: number | null;
  };
  metrics: Record<string, number>;
}

export interface AdminPaymentReconciliationSummary {
  executedAt: string;
  durationMs: number;
  skipped?: boolean;
  skipReason?: "already_running" | "database_not_configured";
  scannedStuckPayments: number;
  reconciledPaymentsCaptured: number;
  reconciledPaymentsFailed: number;
  retriedPayments: number;
  deadLetteredPayments: number;
  unsupportedPayments: number;
  scannedStuckRefunds: number;
  requeuedStuckRefunds: number;
  reconciledRefundsSucceeded: number;
  reconciledRefundsFailed: number;
  retriedRefunds: number;
  deadLetteredRefunds: number;
  unsupportedRefunds: number;
  processedPaymentOutbox: number;
  processedRefundOutbox: number;
  recoveredWebhooks: number;
  rejectedWebhooks: number;
  deadLetteredWebhooks: number;
  providerErrors: number;
  staleLeases: number;
  phaseErrors: string[];
}

export interface AdminWebhookReplayResult {
  replayed: boolean;
  webhookEventId: string;
  webhookStatus: string;
  processingOutcome: string | null;
  paymentId?: string;
  refundId?: string;
  outboxEventId: string;
}
