import { CATALOG_PRODUCTS } from "@/data/catalog";
import { calculateOrderTotals } from "@/lib/checkout";
import type {
  CustomerProfile,
  DemoOrderRecord,
  SavedAddress,
} from "@/types/account";
import type { OrderLineItemSnapshot } from "@/types/checkout";

/** Default static demonstration profile for /account/profile. */
export const DEFAULT_DEMO_PROFILE: CustomerProfile = {
  fullName: "Ananya Sharma",
  email: "ananya.demo@example.com",
  mobileNumber: "9876543210",
  preferredFulfillmentNote: "Leave parcel at doorstep in plastic-free sleeve",
};

/** Default static demonstration addresses for /account/addresses. */
export const DEFAULT_DEMO_ADDRESSES: readonly SavedAddress[] = [
  {
    id: "addr-demo-home",
    label: "Home",
    houseDetails: "Flat 4B, Maple Courtyard",
    street: "12th Main Road, Indiranagar",
    city: "Bengaluru",
    state: "Karnataka",
    pinCode: "560038",
    landmark: "Near Botanical Park",
    isDefault: true,
  },
  {
    id: "addr-demo-studio",
    label: "Work Studio",
    houseDetails: "Suite 204, Cedar Loft",
    street: "88 Church Street",
    city: "Bengaluru",
    state: "Karnataka",
    pinCode: "560001",
    landmark: "Opposite Old Bookshop",
    isDefault: false,
  },
];

function buildSeedLineItem(
  productId: string,
  quantity: number
): OrderLineItemSnapshot {
  const product =
    CATALOG_PRODUCTS.find((item) => item.id === productId) ??
    CATALOG_PRODUCTS[0];
  return {
    productId: product.id,
    slug: product.slug,
    name: product.name,
    storeName: product.storeName,
    categoryLabel: product.categoryLabel,
    imageSrc: product.imageSrc,
    imageAlt: product.imageAlt,
    unitPriceCents: product.priceCents,
    quantity,
    lineTotalCents: product.priceCents * quantity,
  };
}

function buildSeedDemoOrder(params: {
  orderReference: string;
  createdAt: string;
  status: DemoOrderRecord["status"];
  paymentMethod: DemoOrderRecord["paymentMethod"];
  paymentMethodLabel: string;
  items: { productId: string; quantity: number }[];
}): DemoOrderRecord {
  const snapshots = params.items.map((entry) =>
    buildSeedLineItem(entry.productId, entry.quantity)
  );
  const cartLikeItems = snapshots.map((snap) => ({
    product:
      CATALOG_PRODUCTS.find((p) => p.id === snap.productId) ??
      CATALOG_PRODUCTS[0],
    quantity: snap.quantity,
  }));

  return {
    orderReference: params.orderReference,
    createdAt: params.createdAt,
    isDemoOrder: true,
    status: params.status,
    customer: {
      fullName: DEFAULT_DEMO_PROFILE.fullName,
      email: DEFAULT_DEMO_PROFILE.email,
      mobileNumber: DEFAULT_DEMO_PROFILE.mobileNumber,
    },
    deliveryAddress: {
      houseDetails: DEFAULT_DEMO_ADDRESSES[0].houseDetails,
      street: DEFAULT_DEMO_ADDRESSES[0].street,
      city: DEFAULT_DEMO_ADDRESSES[0].city,
      state: DEFAULT_DEMO_ADDRESSES[0].state,
      pinCode: DEFAULT_DEMO_ADDRESSES[0].pinCode,
      landmark: DEFAULT_DEMO_ADDRESSES[0].landmark,
    },
    paymentMethod: params.paymentMethod,
    paymentMethodLabel: params.paymentMethodLabel,
    items: snapshots,
    totals: calculateOrderTotals(cartLikeItems),
  };
}

/** Seeded demonstration orders so /account/orders is inspectable immediately. */
export const DEFAULT_DEMO_ORDERS: readonly DemoOrderRecord[] = [
  buildSeedDemoOrder({
    orderReference: "SS-DEMO-SEED-4821",
    createdAt: "2026-11-28T11:30:00Z",
    status: "Demo Delivered",
    paymentMethod: "upi",
    paymentMethodLabel: "UPI",
    items: [
      { productId: "prod-stoneware-carafe", quantity: 1 },
      { productId: "prod-botanical-elixir", quantity: 1 },
    ],
  }),
  buildSeedDemoOrder({
    orderReference: "SS-DEMO-SEED-3190",
    createdAt: "2026-11-16T15:45:00Z",
    status: "Demo Packing",
    paymentMethod: "cod",
    paymentMethodLabel: "Cash on Delivery",
    items: [{ productId: "prod-waxed-tote", quantity: 1 }],
  }),
];
