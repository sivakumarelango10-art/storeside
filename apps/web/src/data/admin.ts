import type {
  AdminActivityEvent,
  AdminCategoryItem,
  PlatformSettings,
  PlatformTrendPoint,
} from "@/types/admin";

export const SEED_ADMIN_CATEGORIES: AdminCategoryItem[] = [
  {
    id: "cat-tableware",
    slug: "tableware",
    name: "Tableware",
    description:
      "Hand-thrown stoneware, ceramics, and refillable dining essentials.",
    status: "Active",
    isBuiltIn: true,
  },
  {
    id: "cat-textiles",
    slug: "textiles",
    name: "Textiles",
    description: "Unbleached organic linen produce bags, napkins, and wraps.",
    status: "Active",
    isBuiltIn: true,
  },
  {
    id: "cat-skincare",
    slug: "skincare",
    name: "Skincare",
    description:
      "Small-batch botanical elixirs and refillable apothecary goods.",
    status: "Active",
    isBuiltIn: true,
  },
  {
    id: "cat-carry",
    slug: "carry",
    name: "Carry & Goods",
    description: "Waxed organic canvas market totes and repairable field bags.",
    status: "Active",
    isBuiltIn: true,
  },
  {
    id: "cat-workspace",
    slug: "workspace",
    name: "Workspace",
    description: "FSC-certified solid wood desk trays and studio organizers.",
    status: "Active",
    isBuiltIn: true,
  },
  {
    id: "cat-tea",
    slug: "tea",
    name: "Tea & Rituals",
    description: "Carved bamboo matcha whisks, tea trays, and daily ritual ware.",
    status: "Active",
    isBuiltIn: true,
  },
];

export const SEED_ADMIN_ACTIVITY_LOGS: AdminActivityEvent[] = [
  {
    id: "act-1",
    eventType: "Order Placed",
    description:
      "Multi-seller demo order SS-260301-4182 placed across Hearth & Kiln and Timber & Fold.",
    timestamp: "2026-03-01T09:42:00.000Z",
    entityLabel: "SS-260301-4182",
    entityType: "Order",
  },
  {
    id: "act-2",
    eventType: "Store Settings Updated",
    description:
      "Oat & Loom updated plastic-free linen care and shipping policy notes in demo workspace.",
    timestamp: "2026-02-28T18:20:00.000Z",
    entityLabel: "Oat & Loom",
    entityType: "Seller",
  },
  {
    id: "act-3",
    eventType: "Product Updated",
    description:
      "Verdant Apothecary refreshed refill pouch specifications for Cedar Botanical Hand Elixir.",
    timestamp: "2026-02-27T14:15:00.000Z",
    entityLabel: "Cedar Botanical Hand Elixir",
    entityType: "Product",
  },
  {
    id: "act-4",
    eventType: "Demo Moderation Action",
    description:
      "Catalog hygiene review completed for Bamboo Matcha Whisk Set (status: Clear).",
    timestamp: "2026-02-26T11:05:00.000Z",
    entityLabel: "Bamboo Matcha Whisk Set",
    entityType: "Product",
  },
  {
    id: "act-5",
    eventType: "Product Created",
    description:
      "Studio Kura published Bamboo Tea Tray to the Tea & Rituals collection.",
    timestamp: "2026-02-24T10:30:00.000Z",
    entityLabel: "Bamboo Tea Tray",
    entityType: "Product",
  },
  {
    id: "act-6",
    eventType: "Seller Added",
    description:
      "Alder Studio onboarded as an independent woodcraft seller in the demo directory.",
    timestamp: "2026-02-20T09:00:00.000Z",
    entityLabel: "Alder Studio",
    entityType: "Seller",
  },
];

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  platformName: "StoreSide",
  tagline: "Thoughtfully Made Goods from Independent Stores",
  description:
    "Multi-tenant, eco-conscious e-commerce marketplace connecting independent makers with plastic-free fulfillment standards.",
  supportEmail: "platform@storeside.demo",
  supportPhone: "+1 (503) 555-0190",
  headquarters: "Portland, Oregon",
  freeShippingThresholdDollars: "95.00",
  standardShippingFeeDollars: "8.00",
  featuredCategoriesSummary:
    "Tableware, Textiles, Skincare, Carry & Goods, Workspace, Tea & Rituals",
  notifyNewSeller: true,
  notifyFlaggedProduct: true,
  notifyOrderPlaced: true,
  demoBannerEnabled: true,
};

export const BASE_PLATFORM_TREND_SERIES: PlatformTrendPoint[] = [
  { label: "Oct", revenueCents: 640000, ordersCount: 58, sellersCount: 3 },
  { label: "Nov", revenueCents: 815000, ordersCount: 74, sellersCount: 4 },
  { label: "Dec", revenueCents: 1120000, ordersCount: 102, sellersCount: 4 },
  { label: "Jan", revenueCents: 790000, ordersCount: 69, sellersCount: 5 },
  { label: "Feb", revenueCents: 945000, ordersCount: 84, sellersCount: 6 },
  { label: "Mar", revenueCents: 1080000, ordersCount: 92, sellersCount: 6 },
];
