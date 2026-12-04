import {
  LOW_STOCK_THRESHOLD,
  SEED_DEMO_SELLER_ORDERS,
  SELLER_CATEGORY_OPTIONS,
} from "@/data/seller";
import { isValidEmail } from "@/lib/validation";
import type { DemoOrderRecord } from "@/types/account";
import type {
  EditableStoreSettings,
  SellerAnalyticsSummary,
  SellerFilteredOrder,
  SellerOrderItem,
  SellerOrderStatus,
  SellerProduct,
  SellerProductCategory,
  SellerProductFormErrors,
  SellerProductFormValues,
  StoreSettingsFormErrors,
} from "@/types/seller";

export function getCategoryLabel(category: SellerProductCategory): string {
  return (
    SELLER_CATEGORY_OPTIONS.find((item) => item.value === category)?.label ??
    "Goods"
  );
}

export function slugifyProductName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function getStockLevelBadge(stockCount: number): {
  label: string;
  variant: "eco" | "warm" | "neutral";
} {
  if (stockCount <= 0) {
    return { label: "Out of stock", variant: "warm" };
  }
  if (stockCount <= LOW_STOCK_THRESHOLD) {
    return { label: "Low stock", variant: "warm" };
  }
  return { label: "In stock", variant: "eco" };
}

export function getSellerOrderStatusBadgeVariant(
  status: SellerOrderStatus,
): "eco" | "warm" | "neutral" | "solid" {
  switch (status) {
    case "Delivered":
      return "eco";
    case "Shipped":
    case "Packed":
      return "solid";
    case "Processing":
    case "Pending":
      return "warm";
    case "Cancelled":
      return "neutral";
  }
}

function mapDemoOrderStatusToSellerStatus(
  status: DemoOrderRecord["status"],
): SellerOrderStatus {
  switch (status) {
    case "Demo Delivered":
      return "Delivered";
    case "Demo Packing":
      return "Packed";
    case "Demo Confirmed":
    default:
      return "Processing";
  }
}

export function getSellerOrderOverrideKey(
  storeSlug: string,
  orderReference: string,
): string {
  return `${storeSlug}::${orderReference}`;
}

export function filterOrdersForSeller(
  customerOrderHistory: DemoOrderRecord[],
  sellerProducts: SellerProduct[],
  storeSlug: string,
  statusOverrides: Record<string, SellerOrderStatus>,
): SellerFilteredOrder[] {
  const storeProducts = sellerProducts.filter(
    (product) => product.storeSlug === storeSlug,
  );
  const storeProductById = new Map(
    storeProducts.map((product) => [product.id, product]),
  );

  const combinedSource: {
    order: DemoOrderRecord;
    isSampleOrder: boolean;
    defaultStatus?: SellerOrderStatus;
  }[] = [
    ...customerOrderHistory.map((order) => ({
      order,
      isSampleOrder: false,
    })),
    ...SEED_DEMO_SELLER_ORDERS.filter(
      (entry) =>
        !customerOrderHistory.some(
          (customerOrder) =>
            customerOrder.orderReference === entry.order.orderReference,
        ),
    ).map((entry) => ({
      order: entry.order,
      isSampleOrder: true,
      defaultStatus: entry.defaultSellerStatus,
    })),
  ];

  const filtered: SellerFilteredOrder[] = [];

  for (const entry of combinedSource) {
    const { order } = entry;
    const matchingItems: SellerOrderItem[] = [];

    for (const item of order.items) {
      const ownedProduct = storeProductById.get(item.productId);
      if (!ownedProduct) {
        continue;
      }

      matchingItems.push({
        productId: item.productId,
        slug: item.slug,
        name: item.name,
        sku: ownedProduct.sku,
        imageSrc: item.imageSrc,
        imageAlt: item.imageAlt,
        unitPriceCents: item.unitPriceCents,
        quantity: item.quantity,
        lineTotalCents: item.lineTotalCents,
      });
    }

    if (matchingItems.length === 0) {
      continue;
    }

    const sellerItemCount = matchingItems.reduce(
      (sum, item) => sum + item.quantity,
      0,
    );
    const sellerSubtotalCents = matchingItems.reduce(
      (sum, item) => sum + item.lineTotalCents,
      0,
    );
    const totalOrderItemsCount = order.items.reduce(
      (sum, item) => sum + item.quantity,
      0,
    );
    const overrideKey = getSellerOrderOverrideKey(
      storeSlug,
      order.orderReference,
    );
    const status =
      statusOverrides[overrideKey] ??
      entry.defaultStatus ??
      mapDemoOrderStatusToSellerStatus(order.status);

    const addr = order.deliveryAddress;
    const shippingSummary = [
      addr.houseDetails,
      addr.street,
      addr.city,
      addr.state,
      addr.pinCode,
    ]
      .filter(Boolean)
      .join(", ");

    filtered.push({
      orderReference: order.orderReference,
      createdAt: order.createdAt,
      storeSlug,
      status,
      customerName: order.customer.fullName,
      customerEmail: order.customer.email,
      customerPhone: order.customer.mobileNumber,
      shippingSummary,
      paymentMethodLabel: order.paymentMethodLabel,
      sellerItems: matchingItems,
      sellerItemCount,
      sellerSubtotalCents,
      isMixedSellerOrder: matchingItems.length < order.items.length,
      totalOrderItemsCount,
      isSampleOrder: entry.isSampleOrder,
    });
  }

  return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function computeSellerDashboardAnalytics(
  storeProducts: SellerProduct[],
  sellerOrders: SellerFilteredOrder[],
): SellerAnalyticsSummary {
  const activeOrders = sellerOrders.filter(
    (order) => order.status !== "Cancelled",
  );
  const totalRevenueCents = activeOrders.reduce(
    (sum, order) => sum + order.sellerSubtotalCents,
    0,
  );
  const uniqueCustomers = new Set(
    sellerOrders.map((order) => order.customerEmail.toLowerCase()),
  );

  return {
    totalRevenueCents,
    totalOrdersCount: sellerOrders.length,
    totalProductsCount: storeProducts.length,
    publishedProductsCount: storeProducts.filter(
      (product) => product.status === "published",
    ).length,
    totalCustomersCount: uniqueCustomers.size,
    lowStockCount: storeProducts.filter(
      (product) =>
        product.stockCount > 0 && product.stockCount <= LOW_STOCK_THRESHOLD,
    ).length,
    outOfStockCount: storeProducts.filter((product) => product.stockCount <= 0)
      .length,
  };
}

export function validateSellerProductForm(
  values: SellerProductFormValues,
): SellerProductFormErrors {
  const errors: SellerProductFormErrors = {};

  if (values.name.trim().length < 3) {
    errors.name = "Product name must be at least 3 characters.";
  }

  if (values.sku.trim().length < 3) {
    errors.sku = "SKU must be at least 3 characters (e.g. SS-HK-005).";
  }

  const parsedPrice = Number(values.price);
  if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
    errors.price = "Enter a valid price greater than $0.00.";
  }

  if (values.compareAtPrice.trim().length > 0) {
    const parsedCompare = Number(values.compareAtPrice);
    if (!Number.isFinite(parsedCompare) || parsedCompare <= parsedPrice) {
      errors.compareAtPrice =
        "Compare-at price must be higher than the selling price.";
    }
  }

  const parsedStock = Number(values.stockCount);
  if (
    values.stockCount.trim().length === 0 ||
    !Number.isInteger(parsedStock) ||
    parsedStock < 0
  ) {
    errors.stockCount = "Stock quantity must be 0 or a positive whole number.";
  }

  if (values.shortDescription.trim().length < 10) {
    errors.shortDescription =
      "Short description must be at least 10 characters.";
  }

  if (values.description.trim().length < 20) {
    errors.description = "Full description must be at least 20 characters.";
  }

  const trimmedImage = values.imageSrc.trim();
  if (!trimmedImage) {
    errors.imageSrc = "Select or provide a product image path.";
  } else if (
    !trimmedImage.startsWith("/") &&
    !trimmedImage.startsWith("https://") &&
    !trimmedImage.startsWith("http://")
  ) {
    errors.imageSrc =
      "Image path must start with '/', 'https://', or 'http://'.";
  }

  return errors;
}

export function validateStoreSettingsForm(
  values: EditableStoreSettings,
): StoreSettingsFormErrors {
  const errors: StoreSettingsFormErrors = {};

  if (values.name.trim().length < 2) {
    errors.name = "Store name must be at least 2 characters.";
  }

  if (values.description.trim().length < 15) {
    errors.description = "Store description must be at least 15 characters.";
  }

  if (values.location.trim().length < 2) {
    errors.location = "Enter a valid city or studio location.";
  }

  if (!isValidEmail(values.contactEmail)) {
    errors.contactEmail = "Enter a valid contact email address.";
  }

  if (values.ecoPledge.trim().length < 8) {
    errors.ecoPledge = "Eco pledge must be at least 8 characters.";
  }

  if (values.aboutIntro.trim().length < 12) {
    errors.aboutIntro = "About headline must be at least 12 characters.";
  }

  if (values.aboutStory.trim().length < 20) {
    errors.aboutStory = "Studio story must be at least 20 characters.";
  }

  if (values.shippingPolicy.trim().length < 10) {
    errors.shippingPolicy = "Shipping policy must be at least 10 characters.";
  }

  if (values.returnsPolicy.trim().length < 10) {
    errors.returnsPolicy = "Returns policy must be at least 10 characters.";
  }

  if (values.cancellationPolicy.trim().length < 10) {
    errors.cancellationPolicy =
      "Cancellation policy must be at least 10 characters.";
  }

  return errors;
}
