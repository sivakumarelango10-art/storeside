import { CATALOG_PRODUCTS } from "@/data/catalog";
import { DEMO_STORES, getStoreSlugByName } from "@/data/stores";
import type { DemoOrderRecord } from "@/types/account";
import type {
  EditableStoreSettings,
  InventoryAdjustmentRecord,
  SampleAnalyticsPoint,
  SellerOrderStatus,
  SellerProduct,
  SellerProductCategory,
} from "@/types/seller";

export const SELLER_CATEGORY_OPTIONS: {
  value: SellerProductCategory;
  label: string;
}[] = [
  { value: "tableware", label: "Tableware" },
  { value: "textiles", label: "Textiles" },
  { value: "skincare", label: "Skincare" },
  { value: "carry", label: "Carry & Goods" },
  { value: "workspace", label: "Workspace" },
  { value: "tea", label: "Tea & Rituals" },
];

export const SELLER_IMAGE_PRESETS: { label: string; src: string }[] = [
  { label: "Stoneware & Ceramics", src: "/images/product-ceramic.jpg" },
  { label: "Canvas & Carry", src: "/images/product-tote.jpg" },
  { label: "Wood & Workspace", src: "/images/product-desk.jpg" },
  { label: "Tea & Bamboo", src: "/images/product-tea.jpg" },
  { label: "Botanical Skincare", src: "/images/product-skincare.jpg" },
  { label: "Organic Linen", src: "/images/product-linen.jpg" },
  { label: "Studio Craft Banner", src: "/images/sustainability-craft.jpg" },
  { label: "Storefront Hero Banner", src: "/images/hero-sustainable.jpg" },
];

export const INVENTORY_ADJUSTMENT_REASONS: string[] = [
  "Restock batch received",
  "Manual studio count correction",
  "Damaged or quality hold",
  "Wholesale allocation",
  "Returned item restocked",
];

export const SELLER_ORDER_STATUS_OPTIONS: SellerOrderStatus[] = [
  "Pending",
  "Processing",
  "Packed",
  "Shipped",
  "Delivered",
  "Cancelled",
];

export const LOW_STOCK_THRESHOLD = 5;

const STORE_SKU_PREFIX: Record<string, string> = {
  "hearth-and-kiln": "HK",
  "timber-and-fold": "TF",
  "verdant-apothecary": "VA",
  "alder-studio": "AS",
  "studio-kura": "SK",
  "oat-and-loom": "OL",
};

function buildInitialSellerProducts(): SellerProduct[] {
  const storeCounter: Record<string, number> = {};

  const seededFromCatalog: SellerProduct[] = CATALOG_PRODUCTS.map((product) => {
    const storeSlug = getStoreSlugByName(product.storeName) ?? "hearth-and-kiln";
    storeCounter[storeSlug] = (storeCounter[storeSlug] ?? 0) + 1;
    const prefix = STORE_SKU_PREFIX[storeSlug] ?? "SS";
    const skuNumber = String(storeCounter[storeSlug]).padStart(3, "0");

    return {
      id: product.id,
      slug: product.slug,
      storeSlug,
      storeName: product.storeName,
      name: product.name,
      sku: `SS-${prefix}-${skuNumber}`,
      category: product.category,
      categoryLabel: product.categoryLabel,
      priceCents: product.priceCents,
      compareAtCents: product.compareAtCents,
      stockCount: product.stockCount,
      status: "published",
      shortDescription: product.shortDescription,
      description: product.description,
      materialNote: product.materialNote,
      ecoBadge: product.ecoBadge,
      imageSrc: product.imageSrc,
      imageAlt: product.imageAlt,
      popularityScore: product.popularityScore,
      createdAt: product.createdAt,
      updatedAt: product.createdAt,
    };
  });

  const extraDemoProducts: SellerProduct[] = [
    {
      id: "prod-kiln-tea-cup-set",
      slug: "speckled-kiln-tea-cup-pair",
      storeSlug: "hearth-and-kiln",
      storeName: "Hearth & Kiln",
      name: "Speckled Kiln Tea Cup Pair",
      sku: "SS-HK-003",
      category: "tableware",
      categoryLabel: "Tableware",
      priceCents: 4400,
      compareAtCents: 5200,
      stockCount: 3,
      status: "published",
      shortDescription:
        "Two hand-thrown stoneware cups finished in raw iron-flecked ash glaze.",
      description:
        "Thrown from reclaimed clay bodies in small wood-assisted firings, these stackable cups are sized for pour-over coffee, roasted oolong, or everyday table service.",
      materialNote: "Reclaimed stoneware clay · Ash glaze",
      ecoBadge: "Small-batch kiln",
      imageSrc: "/images/product-ceramic.jpg",
      imageAlt: "Speckled Kiln Tea Cup Pair in natural stoneware",
      popularityScore: 76,
      createdAt: "2026-02-18",
      updatedAt: "2026-02-18",
    },
    {
      id: "prod-kiln-serving-platter",
      slug: "unbleached-stoneware-platter",
      storeSlug: "hearth-and-kiln",
      storeName: "Hearth & Kiln",
      name: "Unbleached Stoneware Platter",
      sku: "SS-HK-004",
      category: "tableware",
      categoryLabel: "Tableware",
      priceCents: 6800,
      stockCount: 0,
      status: "draft",
      shortDescription:
        "Wide rimmed sharing platter waiting for spring kiln batch glazing.",
      description:
        "A generous centerpiece platter with raised edges for family-style salads and roasted vegetables. Currently staged as a draft SKU for the upcoming seasonal release.",
      materialNote: "Local stoneware · Matte mineral glaze",
      ecoBadge: "Draft SKU",
      imageSrc: "/images/product-ceramic.jpg",
      imageAlt: "Unbleached Stoneware Platter sample preview",
      popularityScore: 42,
      createdAt: "2026-02-24",
      updatedAt: "2026-02-24",
    },
    {
      id: "prod-canvas-tool-roll",
      slug: "waxed-field-tool-roll",
      storeSlug: "timber-and-fold",
      storeName: "Timber & Fold",
      name: "Waxed Field Tool Roll",
      sku: "SS-TF-002",
      category: "carry",
      categoryLabel: "Carry & Goods",
      priceCents: 5400,
      stockCount: 4,
      status: "published",
      shortDescription:
        "Compact 6-pocket roll in beeswaxed organic duck canvas with brass buckle.",
      description:
        "Designed to organize sketching tools, garden shears, or charging cables without synthetic foam padding.",
      materialNote: "14oz beeswaxed organic cotton · Solid brass",
      ecoBadge: "Plastic-free carry",
      imageSrc: "/images/product-tote.jpg",
      imageAlt: "Waxed Field Tool Roll in olive waxed canvas",
      popularityScore: 81,
      createdAt: "2026-02-14",
      updatedAt: "2026-02-14",
    },
  ];

  return [...seededFromCatalog, ...extraDemoProducts];
}

export const SEED_SELLER_PRODUCTS: SellerProduct[] = buildInitialSellerProducts();

export const SEED_INVENTORY_LOGS: InventoryAdjustmentRecord[] = [
  {
    id: "inv-seed-1",
    productId: "prod-kiln-tea-cup-set",
    productName: "Speckled Kiln Tea Cup Pair",
    sku: "SS-HK-003",
    storeSlug: "hearth-and-kiln",
    previousQuantity: 8,
    delta: -5,
    newQuantity: 3,
    reason: "Wholesale allocation",
    adjustedAt: "2026-03-01T10:15:00.000Z",
  },
  {
    id: "inv-seed-2",
    productId: "prod-stoneware-carafe",
    productName: "Fluted Stoneware Carafe",
    sku: "SS-HK-001",
    storeSlug: "hearth-and-kiln",
    previousQuantity: 10,
    delta: 8,
    newQuantity: 18,
    reason: "Restock batch received",
    adjustedAt: "2026-02-27T14:30:00.000Z",
  },
];

export interface SeedDemoOrderEntry {
  order: DemoOrderRecord;
  defaultSellerStatus?: SellerOrderStatus;
}

export const SEED_DEMO_SELLER_ORDERS: SeedDemoOrderEntry[] = [
  {
    order: {
      orderReference: "SS-260301-4182",
      createdAt: "2026-03-01T09:42:00.000Z",
      isDemoOrder: true,
      status: "Demo Packing",
      customer: {
        fullName: "Meera Nair",
        email: "meera.nair@example.com",
        mobileNumber: "+1 503 555 0148",
      },
      deliveryAddress: {
        houseDetails: "412 NW Alder St, Apt 3B",
        street: "NW Alder Street",
        city: "Portland",
        state: "OR",
        pinCode: "97209",
        landmark: "Near Pearl District",
      },
      paymentMethod: "card",
      paymentMethodLabel: "Card (Demo Checkout)",
      items: [
        {
          productId: "prod-stoneware-carafe",
          slug: "fluted-stoneware-carafe",
          name: "Fluted Stoneware Carafe",
          storeName: "Hearth & Kiln",
          categoryLabel: "Tableware",
          imageSrc: "/images/product-ceramic.jpg",
          imageAlt: "Fluted Stoneware Carafe",
          unitPriceCents: 6400,
          quantity: 2,
          lineTotalCents: 12800,
        },
        {
          productId: "prod-waxed-tote",
          slug: "waxed-canvas-market-tote",
          name: "Waxed Canvas Market Tote",
          storeName: "Timber & Fold",
          categoryLabel: "Carry & Goods",
          imageSrc: "/images/product-tote.jpg",
          imageAlt: "Waxed Canvas Market Tote",
          unitPriceCents: 7800,
          quantity: 1,
          lineTotalCents: 7800,
        },
      ],
      totals: {
        itemCount: 3,
        itemSubtotalCents: 20600,
        shippingFeeCents: 0,
        discountCents: 0,
        discountLabel: null,
        payableTotalCents: 20600,
        qualifiesFreeShipping: true,
        remainingForFreeShippingCents: 0,
        remainingForBundleDiscountCents: 0,
      },
    },
    defaultSellerStatus: "Packed",
  },
  {
    order: {
      orderReference: "SS-260228-3910",
      createdAt: "2026-02-28T16:10:00.000Z",
      isDemoOrder: true,
      status: "Demo Confirmed",
      customer: {
        fullName: "Daniel Cho",
        email: "daniel.cho@example.com",
        mobileNumber: "+1 415 555 0192",
      },
      deliveryAddress: {
        houseDetails: "88 Valencia St",
        street: "Valencia Street",
        city: "San Francisco",
        state: "CA",
        pinCode: "94103",
        landmark: "Mission District",
      },
      paymentMethod: "upi",
      paymentMethodLabel: "Instant Transfer (Demo)",
      items: [
        {
          productId: "prod-limestone-vase",
          slug: "matte-limestone-vessel",
          name: "Matte Limestone Vessel",
          storeName: "Hearth & Kiln",
          categoryLabel: "Tableware",
          imageSrc: "/images/product-ceramic.jpg",
          imageAlt: "Matte Limestone Vessel",
          unitPriceCents: 5200,
          quantity: 1,
          lineTotalCents: 5200,
        },
        {
          productId: "prod-kiln-tea-cup-set",
          slug: "speckled-kiln-tea-cup-pair",
          name: "Speckled Kiln Tea Cup Pair",
          storeName: "Hearth & Kiln",
          categoryLabel: "Tableware",
          imageSrc: "/images/product-ceramic.jpg",
          imageAlt: "Speckled Kiln Tea Cup Pair",
          unitPriceCents: 4400,
          quantity: 2,
          lineTotalCents: 8800,
        },
      ],
      totals: {
        itemCount: 3,
        itemSubtotalCents: 14000,
        shippingFeeCents: 0,
        discountCents: 0,
        discountLabel: null,
        payableTotalCents: 14000,
        qualifiesFreeShipping: true,
        remainingForFreeShippingCents: 0,
        remainingForBundleDiscountCents: 0,
      },
    },
    defaultSellerStatus: "Processing",
  },
  {
    order: {
      orderReference: "SS-260226-2745",
      createdAt: "2026-02-26T11:25:00.000Z",
      isDemoOrder: true,
      status: "Demo Delivered",
      customer: {
        fullName: "Hannah Lindqvist",
        email: "hannah.l@example.com",
        mobileNumber: "+1 206 555 0133",
      },
      deliveryAddress: {
        houseDetails: "1409 E Pike St",
        street: "E Pike Street",
        city: "Seattle",
        state: "WA",
        pinCode: "98122",
        landmark: "Capitol Hill",
      },
      paymentMethod: "card",
      paymentMethodLabel: "Card (Demo Checkout)",
      items: [
        {
          productId: "prod-botanical-elixir",
          slug: "cedar-botanical-hand-elixir",
          name: "Cedar Botanical Hand Elixir",
          storeName: "Verdant Apothecary",
          categoryLabel: "Skincare",
          imageSrc: "/images/product-skincare.jpg",
          imageAlt: "Cedar Botanical Hand Elixir",
          unitPriceCents: 3800,
          quantity: 2,
          lineTotalCents: 7600,
        },
        {
          productId: "prod-matcha-ritual",
          slug: "bamboo-matcha-whisk-set",
          name: "Bamboo Matcha Whisk Set",
          storeName: "Studio Kura",
          categoryLabel: "Tea & Rituals",
          imageSrc: "/images/product-tea.jpg",
          imageAlt: "Bamboo Matcha Whisk Set",
          unitPriceCents: 5600,
          quantity: 1,
          lineTotalCents: 5600,
        },
        {
          productId: "prod-oak-desk-tray",
          slug: "solid-oak-valet-tray",
          name: "Solid Oak Valet Tray",
          storeName: "Alder Studio",
          categoryLabel: "Workspace",
          imageSrc: "/images/product-desk.jpg",
          imageAlt: "Solid Oak Valet Tray",
          unitPriceCents: 4600,
          quantity: 1,
          lineTotalCents: 4600,
        },
        {
          productId: "prod-linen-pouches",
          slug: "organic-linen-produce-set",
          name: "Organic Linen Produce Set",
          storeName: "Oat & Loom",
          categoryLabel: "Textiles",
          imageSrc: "/images/product-linen.jpg",
          imageAlt: "Organic Linen Produce Set",
          unitPriceCents: 3400,
          quantity: 2,
          lineTotalCents: 6800,
        },
      ],
      totals: {
        itemCount: 6,
        itemSubtotalCents: 24600,
        shippingFeeCents: 0,
        discountCents: 0,
        discountLabel: null,
        payableTotalCents: 24600,
        qualifiesFreeShipping: true,
        remainingForFreeShippingCents: 0,
        remainingForBundleDiscountCents: 0,
      },
    },
    defaultSellerStatus: "Delivered",
  },
];

const BASE_SAMPLE_TREND: SampleAnalyticsPoint[] = [
  { label: "Oct", revenueCents: 184000, ordersCount: 19 },
  { label: "Nov", revenueCents: 242000, ordersCount: 26 },
  { label: "Dec", revenueCents: 318000, ordersCount: 34 },
  { label: "Jan", revenueCents: 229000, ordersCount: 23 },
  { label: "Feb", revenueCents: 276000, ordersCount: 29 },
  { label: "Mar", revenueCents: 341000, ordersCount: 35 },
];

export function getSampleAnalyticsSeriesForStore(
  storeSlug: string,
  liveOrderRevenueCents: number,
  liveOrderCount: number,
): SampleAnalyticsPoint[] {
  const storeIndex = Math.max(
    0,
    DEMO_STORES.findIndex((store) => store.slug === storeSlug),
  );
  const scale = 0.78 + storeIndex * 0.09;

  return BASE_SAMPLE_TREND.map((point, index) => {
    const isCurrentMonth = index === BASE_SAMPLE_TREND.length - 1;
    const scaledRevenue = Math.round(point.revenueCents * scale);
    const scaledOrders = Math.max(4, Math.round(point.ordersCount * scale));

    return {
      label: point.label,
      revenueCents: isCurrentMonth
        ? scaledRevenue + liveOrderRevenueCents
        : scaledRevenue,
      ordersCount: isCurrentMonth
        ? scaledOrders + liveOrderCount
        : scaledOrders,
    };
  });
}

export function getDefaultStoreSettings(
  storeSlug: string,
): EditableStoreSettings | null {
  const store = DEMO_STORES.find((item) => item.slug === storeSlug);
  if (!store) {
    return null;
  }

  return {
    name: store.name,
    description: store.description,
    logo: store.logo,
    banner: store.banner,
    category: store.category,
    location: store.location,
    contactEmail: store.contactEmail,
    ecoPledge: store.ecoPledge,
    aboutIntro: store.about.intro,
    aboutStory: store.about.story,
    sustainabilityHighlights: [...store.sustainabilityHighlights],
    shippingPolicy: store.policies.shipping,
    returnsPolicy: store.policies.returns,
    cancellationPolicy: store.policies.cancellation,
  };
}
