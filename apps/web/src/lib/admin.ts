import { CATALOG_PRODUCTS } from "@/data/catalog";
import { BASE_PLATFORM_TREND_SERIES } from "@/data/admin";
import { SEED_DEMO_SELLER_ORDERS } from "@/data/seller";
import { DEMO_STORES } from "@/data/stores";
import { isValidEmail } from "@/lib/validation";
import type {
  CustomerProfile,
  DemoOrderRecord,
  SavedAddress,
} from "@/types/account";
import type {
  AdminCategoryFormErrors,
  AdminCategoryFormValues,
  AdminCategoryItem,
  AdminCrossSellerOrder,
  AdminCustomerRecord,
  AdminModerationStatus,
  AdminProductView,
  AdminSellerRecord,
  AdminSellerStatus,
  PlatformOverviewSummary,
  PlatformSettings,
  PlatformSettingsErrors,
  PlatformTrendPoint,
} from "@/types/admin";

export function formatAdminTimestamp(isoString: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
      hour12: false,
    }).format(new Date(isoString));
  } catch {
    return isoString;
  }
}

export function formatAdminDate(isoString: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(isoString));
  } catch {
    return isoString;
  }
}

export function formatAdminNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

export function mergeCrossSellerOrders(
  customerOrderHistory: DemoOrderRecord[],
): AdminCrossSellerOrder[] {
  const seenRefs = new Set<string>();
  const combined: DemoOrderRecord[] = [];

  for (const order of customerOrderHistory) {
    if (!seenRefs.has(order.orderReference)) {
      seenRefs.add(order.orderReference);
      combined.push(order);
    }
  }

  for (const entry of SEED_DEMO_SELLER_ORDERS) {
    if (!seenRefs.has(entry.order.orderReference)) {
      seenRefs.add(entry.order.orderReference);
      combined.push(entry.order);
    }
  }

  return combined
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((order) => ({
      order,
      sellersInvolved: Array.from(
        new Set(order.items.map((item) => item.storeName)),
      ),
      totalUnits: order.items.reduce((sum, item) => sum + item.quantity, 0),
      isDemoTransaction: true,
    }));
}

export function buildAdminSellers(
  sellerStatuses: Record<string, AdminSellerStatus>,
  crossSellerOrders: AdminCrossSellerOrder[],
): AdminSellerRecord[] {
  return DEMO_STORES.map((store) => {
    const storeProducts = CATALOG_PRODUCTS.filter(
      (product) => product.storeName === store.name,
    );

    let demoOrderCount = 0;
    let demoRevenueCents = 0;

    for (const entry of crossSellerOrders) {
      const storeItems = entry.order.items.filter(
        (item) => item.storeName === store.name,
      );
      if (storeItems.length > 0) {
        demoOrderCount += 1;
        demoRevenueCents += storeItems.reduce(
          (sum, item) => sum + item.lineTotalCents,
          0,
        );
      }
    }

    return {
      store,
      status: sellerStatuses[store.slug] ?? "Demo Active",
      productCount: storeProducts.length,
      demoOrderCount,
      demoRevenueCents,
    };
  });
}

export function buildAdminCustomers(
  customerProfile: CustomerProfile,
  savedAddresses: SavedAddress[],
  crossSellerOrders: AdminCrossSellerOrder[],
): AdminCustomerRecord[] {
  const map = new Map<string, AdminCustomerRecord>();

  const defaultAddr =
    savedAddresses.find((addr) => addr.isDefault) ?? savedAddresses[0];
  const primaryLocation = defaultAddr
    ? `${defaultAddr.city}, ${defaultAddr.state}`
    : "Demo Account";

  const primaryKey = customerProfile.email.toLowerCase();
  map.set(primaryKey, {
    id: `cust-${primaryKey}`,
    fullName: customerProfile.fullName,
    email: customerProfile.email,
    mobileNumber: customerProfile.mobileNumber,
    locationSummary: primaryLocation,
    orderCount: 0,
    totalSpentCents: 0,
    recentOrders: [],
    isPrimaryDemoAccount: true,
  });

  for (const entry of crossSellerOrders) {
    const order = entry.order;
    const key = order.customer.email.toLowerCase();
    const existing = map.get(key);
    const addr = order.deliveryAddress;
    const orderLocation = [addr.city, addr.state].filter(Boolean).join(", ");

    if (existing) {
      existing.orderCount += 1;
      existing.totalSpentCents += order.totals.payableTotalCents;
      existing.recentOrders.push(order);
    } else {
      map.set(key, {
        id: `cust-${key}`,
        fullName: order.customer.fullName,
        email: order.customer.email,
        mobileNumber: order.customer.mobileNumber,
        locationSummary: orderLocation || "Demo Checkout",
        orderCount: 1,
        totalSpentCents: order.totals.payableTotalCents,
        recentOrders: [order],
        isPrimaryDemoAccount: false,
      });
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => b.totalSpentCents - a.totalSpentCents,
  );
}

export function buildAdminProducts(
  moderationOverrides: Record<
    string,
    { status: AdminModerationStatus; note: string }
  >,
): AdminProductView[] {
  return CATALOG_PRODUCTS.map((product) => {
    const override = moderationOverrides[product.id];
    const moderationStatus = override?.status ?? "Clear";
    return {
      product,
      moderationStatus,
      moderationNote: override?.note,
      listingStatus:
        moderationStatus === "Hidden (Demo)" ? "draft" : "published",
    };
  });
}

export function computePlatformOverview(
  sellers: AdminSellerRecord[],
  customers: AdminCustomerRecord[],
  products: AdminProductView[],
  orders: AdminCrossSellerOrder[],
): PlatformOverviewSummary {
  return {
    totalSellers: sellers.length,
    activeSellers: sellers.filter((s) => s.status === "Demo Active").length,
    totalCustomers: customers.length,
    totalProducts: products.length,
    totalOrders: orders.length,
    grossDemoOrderValueCents: orders.reduce(
      (sum, entry) => sum + entry.order.totals.payableTotalCents,
      0,
    ),
  };
}

export function getPlatformTrendSeries(
  overview: PlatformOverviewSummary,
): PlatformTrendPoint[] {
  return BASE_PLATFORM_TREND_SERIES.map((point, index) => {
    const isCurrentMonth = index === BASE_PLATFORM_TREND_SERIES.length - 1;
    if (!isCurrentMonth) {
      return point;
    }
    return {
      label: point.label,
      revenueCents: point.revenueCents + overview.grossDemoOrderValueCents,
      ordersCount: point.ordersCount + overview.totalOrders,
      sellersCount: overview.totalSellers,
    };
  });
}

export function getCategoryProductCounts(
  categories: AdminCategoryItem[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const cat of categories) {
    counts[cat.slug] = CATALOG_PRODUCTS.filter(
      (product) => product.category === cat.slug,
    ).length;
  }
  return counts;
}

export function validateCategoryForm(
  values: AdminCategoryFormValues,
  existingCategories: AdminCategoryItem[],
  editingId?: string,
): AdminCategoryFormErrors {
  const errors: AdminCategoryFormErrors = {};
  const trimmedName = values.name.trim();
  const trimmedSlug = values.slug.trim().toLowerCase();

  if (trimmedName.length < 2) {
    errors.name = "Category name must be at least 2 characters.";
  }

  if (!/^[a-z0-9-]+$/.test(trimmedSlug) || trimmedSlug.length < 2) {
    errors.slug = "Slug must contain lowercase letters, numbers, or hyphens.";
  } else if (
    existingCategories.some(
      (cat) => cat.slug === trimmedSlug && cat.id !== editingId,
    )
  ) {
    errors.slug = "Another category already uses this slug.";
  }

  if (values.description.trim().length < 10) {
    errors.description = "Description must be at least 10 characters.";
  }

  return errors;
}

export function validatePlatformSettings(
  values: PlatformSettings,
): PlatformSettingsErrors {
  const errors: PlatformSettingsErrors = {};

  if (values.platformName.trim().length < 2) {
    errors.platformName = "Platform name must be at least 2 characters.";
  }
  if (values.tagline.trim().length < 8) {
    errors.tagline = "Tagline must be at least 8 characters.";
  }
  if (values.description.trim().length < 15) {
    errors.description = "Description must be at least 15 characters.";
  }
  if (!isValidEmail(values.supportEmail)) {
    errors.supportEmail = "Enter a valid support email address.";
  }
  if (values.supportPhone.trim().length < 7) {
    errors.supportPhone = "Enter a valid support phone number.";
  }
  if (values.headquarters.trim().length < 3) {
    errors.headquarters = "Enter a valid headquarters location.";
  }

  const threshold = Number(values.freeShippingThresholdDollars);
  if (!Number.isFinite(threshold) || threshold < 0) {
    errors.freeShippingThresholdDollars =
      "Enter a valid non-negative dollar threshold.";
  }

  const fee = Number(values.standardShippingFeeDollars);
  if (!Number.isFinite(fee) || fee < 0) {
    errors.standardShippingFeeDollars =
      "Enter a valid non-negative shipping fee.";
  }

  return errors;
}
