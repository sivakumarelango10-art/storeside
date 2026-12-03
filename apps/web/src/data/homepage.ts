/**
 * Static demonstration catalog and editorial content for StoreSide Phase 1.
 *
 * Clearly isolated from future backend API contracts; all monetary amounts are
 * represented in integer cents to match platform currency precision rules.
 */

export type CategorySlug =
  | "all"
  | "tableware"
  | "textiles"
  | "skincare"
  | "carry"
  | "workspace"
  | "tea";

export interface ShoppingCategory {
  id: Exclude<CategorySlug, "all">;
  name: string;
  tagline: string;
  itemCountLabel: string;
  imageSrc: string;
  imageAlt: string;
}

export interface DemoProduct {
  id: string;
  slug: string;
  name: string;
  category: Exclude<CategorySlug, "all">;
  categoryLabel: string;
  storeName: string;
  storeLocation: string;
  priceCents: number;
  compareAtCents?: number;
  rating: string;
  reviewCount: number;
  ecoBadge: string;
  materialNote: string;
  imageSrc: string;
  imageAlt: string;
  isNew?: boolean;
}

export interface TrendingCollection {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  curatedCount: string;
  ecoHighlight: string;
  imageSrc: string;
  imageAlt: string;
  filterCategory: Exclude<CategorySlug, "all">;
}

export interface IndependentSeller {
  id: string;
  name: string;
  handle: string;
  location: string;
  foundedYear: string;
  specialty: string;
  ecoPledge: string;
  story: string;
  featuredProductImage: string;
  featuredProductAlt: string;
  activeListingsLabel: string;
}

export interface EcoPillar {
  id: string;
  metric: string;
  title: string;
  description: string;
}

export interface FooterColumn {
  heading: string;
  links: { label: string; href: string }[];
}

export const DEMO_ANNOUNCEMENT = {
  badge: "Prototype Preview",
  text: "Plastic-free parcels across 340+ independent stores · Zero platform fees for new makers for 60 days",
  ctaLabel: "Explore Eco Pledge",
  ctaHref: "#sustainability",
} as const;

export const NAV_LINKS = [
  { label: "Categories", href: "#categories" },
  { label: "Featured Goods", href: "#featured-products" },
  { label: "Collections", href: "#collections" },
  { label: "Independent Sellers", href: "#sellers" },
  { label: "Sustainability", href: "#sustainability" },
] as const;

export const SEARCH_SCOPES = [
  { value: "all", label: "All Stores" },
  { value: "tableware", label: "Ceramics & Tableware" },
  { value: "textiles", label: "Organic Textiles" },
  { value: "skincare", label: "Botanical Care" },
  { value: "carry", label: "Everyday Carry" },
  { value: "workspace", label: "Workspace & Wood" },
  { value: "tea", label: "Tea & Pantry" },
] as const;

export const POPULAR_SEARCH_TERMS = [
  "Stoneware",
  "Waxed Tote",
  "Matcha",
  "White Oak",
  "Botanical Serum",
  "Linen Pouch",
] as const;

export const SHOPPING_CATEGORIES: readonly ShoppingCategory[] = [
  {
    id: "tableware",
    name: "Ceramics & Tableware",
    tagline: "Wheel-thrown stoneware & vessels",
    itemCountLabel: "42 maker pieces",
    imageSrc: "/images/product-ceramic.jpg",
    imageAlt: "Speckled stoneware pour-over carafe and ceramic cup on travertine",
  },
  {
    id: "textiles",
    name: "Organic Textiles",
    tagline: "Undyed flax linen & woven storage",
    itemCountLabel: "29 maker pieces",
    imageSrc: "/images/product-linen.jpg",
    imageAlt: "Undyed woven organic linen drawstring pouches with cotton cord",
  },
  {
    id: "skincare",
    name: "Botanical Care",
    tagline: "Refillable glass apothecary blends",
    itemCountLabel: "34 maker pieces",
    imageSrc: "/images/product-botanical.jpg",
    imageAlt: "Amber glass botanical dropper bottle beside a carved walnut bowl",
  },
  {
    id: "carry",
    name: "Everyday Carry",
    tagline: "Waxed organic canvas & cork trim",
    itemCountLabel: "18 maker pieces",
    imageSrc: "/images/product-tote.jpg",
    imageAlt: "Moss-green waxed canvas market tote bag with natural cork base",
  },
  {
    id: "workspace",
    name: "Workspace & Wood",
    tagline: "FSC white oak & solid brass tools",
    itemCountLabel: "24 maker pieces",
    imageSrc: "/images/product-desk.jpg",
    imageAlt: "Solid white oak desk tray with sage ceramic pen cup and brass weight",
  },
  {
    id: "tea",
    name: "Tea & Pantry",
    tagline: "Matcha chawan & bamboo craft",
    itemCountLabel: "31 maker pieces",
    imageSrc: "/images/product-tea.jpg",
    imageAlt: "Forest-moss glazed matcha bowl, bamboo whisk, and scoop on ash wood",
  },
];

export const FEATURED_PRODUCTS: readonly DemoProduct[] = [
  {
    id: "prod-stoneware-carafe",
    slug: "kyoto-speckled-pour-over-set",
    name: "Speckled Stoneware Pour-Over Set",
    category: "tableware",
    categoryLabel: "Ceramics & Tableware",
    storeName: "Hearth & Kiln",
    storeLocation: "Portland, OR",
    priceCents: 6800,
    rating: "4.9",
    reviewCount: 84,
    ecoBadge: "Reclaimed Clay",
    materialNote: "Lead-free mineral glaze",
    imageSrc: "/images/product-ceramic.jpg",
    imageAlt: "Handmade speckled stoneware pour-over coffee carafe and cup on travertine",
    isNew: true,
  },
  {
    id: "prod-waxed-tote",
    slug: "moss-canvas-cork-market-tote",
    name: "Moss Canvas & Cork Market Tote",
    category: "carry",
    categoryLabel: "Everyday Carry",
    storeName: "Timber & Fold",
    storeLocation: "Asheville, NC",
    priceCents: 9400,
    compareAtCents: 11200,
    rating: "4.8",
    reviewCount: 61,
    ecoBadge: "Plant-Waxed",
    materialNote: "GOTS organic cotton + cork",
    imageSrc: "/images/product-tote.jpg",
    imageAlt: "Structured moss-green waxed canvas tote bag with cork base and straps",
  },
  {
    id: "prod-oak-desk-tray",
    slug: "ash-oak-modular-desk-tray",
    name: "White Oak Desk Valet & Pen Cup",
    category: "workspace",
    categoryLabel: "Workspace & Wood",
    storeName: "Alder Studio",
    storeLocation: "Minneapolis, MN",
    priceCents: 7600,
    rating: "4.9",
    reviewCount: 47,
    ecoBadge: "FSC Certified",
    materialNote: "Beeswax oil hand finish",
    imageSrc: "/images/product-desk.jpg",
    imageAlt: "Solid white oak desk organizer tray with matte sage pen cup and brass weight",
    isNew: true,
  },
  {
    id: "prod-matcha-ritual",
    slug: "forest-glaze-matcha-chawan-set",
    name: "Forest Glaze Matcha Chawan & Whisk",
    category: "tea",
    categoryLabel: "Tea & Pantry",
    storeName: "Studio Kura",
    storeLocation: "Seattle, WA",
    priceCents: 8200,
    rating: "5.0",
    reviewCount: 112,
    ecoBadge: "Small Batch",
    materialNote: "Wild-harvested bamboo whisk",
    imageSrc: "/images/product-tea.jpg",
    imageAlt: "Matte moss-green glazed matcha bowl with bamboo whisk and scoop on wood",
  },
  {
    id: "prod-botanical-elixir",
    slug: "cold-pressed-meadow-barrier-oil",
    name: "Cold-Pressed Meadow Barrier Oil",
    category: "skincare",
    categoryLabel: "Botanical Care",
    storeName: "Verdant Apothecary",
    storeLocation: "Burlington, VT",
    priceCents: 4400,
    rating: "4.9",
    reviewCount: 93,
    ecoBadge: "Refillable Glass",
    materialNote: "Recycled amber glass + cork",
    imageSrc: "/images/product-botanical.jpg",
    imageAlt: "Amber glass skincare dropper bottle with cork collar on limestone",
  },
  {
    id: "prod-linen-pouches",
    slug: "undyed-flax-pantry-pouch-trio",
    name: "Undyed Belgian Linen Pouch Trio",
    category: "textiles",
    categoryLabel: "Organic Textiles",
    storeName: "Oat & Loom",
    storeLocation: "Eugene, OR",
    priceCents: 3600,
    rating: "4.8",
    reviewCount: 52,
    ecoBadge: "Zero Dye",
    materialNote: "100% European flax linen",
    imageSrc: "/images/product-linen.jpg",
    imageAlt: "Two undyed textured organic linen drawstring pouches with cotton cords",
  },
];

export const TRENDING_COLLECTIONS: readonly TrendingCollection[] = [
  {
    id: "col-slow-morning",
    title: "Slow Morning Rituals",
    subtitle: "Hand-thrown vessels & loose-leaf calm",
    description:
      "Tactile stoneware drippers, forest-glazed matcha bowls, and quiet morning pieces crafted in small studio runs.",
    curatedCount: "18 items · 6 makers",
    ecoHighlight: "Zero synthetic glazes",
    imageSrc: "/images/product-tea.jpg",
    imageAlt: "Glazed ceramic matcha bowl and bamboo whisk on warm oak",
    filterCategory: "tea",
  },
  {
    id: "col-warm-workspace",
    title: "Warm Minimalist Desk",
    subtitle: "Natural timber, stone & quiet focus",
    description:
      "Replace plastic organizers with heirloom white oak trays, matte stoneware cups, and timeless brushed brass.",
    curatedCount: "14 items · 4 makers",
    ecoHighlight: "FSC-certified timber",
    imageSrc: "/images/product-desk.jpg",
    imageAlt: "Handcrafted white oak desk tray with sage ceramic cup",
    filterCategory: "workspace",
  },
  {
    id: "col-refill-pantry",
    title: "Low-Waste Everyday Carry",
    subtitle: "Durable natural fibers built to last",
    description:
      "Unbleached Belgian linen storage pouches and plant-waxed market totes designed to eliminate single-use bags.",
    curatedCount: "22 items · 5 makers",
    ecoHighlight: "100% biodegradable fibers",
    imageSrc: "/images/product-tote.jpg",
    imageAlt: "Moss-green waxed canvas and cork market tote",
    filterCategory: "carry",
  },
];

export const INDEPENDENT_SELLERS: readonly IndependentSeller[] = [
  {
    id: "seller-hearth-kiln",
    name: "Hearth & Kiln",
    handle: "@hearthandkiln",
    location: "Portland, Oregon",
    foundedYear: "Est. 2021",
    specialty: "Wood-fired & speckled stoneware",
    ecoPledge: "100% reclaimed studio clay",
    story:
      "A two-person ceramic studio firing small weekly batches using recycled clay trimmings and solar kiln power.",
    featuredProductImage: "/images/product-ceramic.jpg",
    featuredProductAlt: "Speckled stoneware pour-over carafe by Hearth & Kiln",
    activeListingsLabel: "16 studio pieces",
  },
  {
    id: "seller-timber-fold",
    name: "Timber & Fold",
    handle: "@timberandfold",
    location: "Asheville, North Carolina",
    foundedYear: "Est. 2019",
    specialty: "Plant-waxed canvas & cork carry",
    ecoPledge: "Lifetime seam repair guarantee",
    story:
      "Water-resistant everyday bags sewn from organic US cotton duck and sustainably harvested Mediterranean cork.",
    featuredProductImage: "/images/product-tote.jpg",
    featuredProductAlt: "Moss canvas and cork tote bag by Timber & Fold",
    activeListingsLabel: "12 carry goods",
  },
  {
    id: "seller-verdant",
    name: "Verdant Apothecary",
    handle: "@verdantbotanicals",
    location: "Burlington, Vermont",
    foundedYear: "Est. 2022",
    specialty: "Cold-pressed botanical skincare",
    ecoPledge: "Closed-loop glass refill program",
    story:
      "Waterless skin oils and balms formulated with organic meadowfoam, sea buckthorn, and steam-distilled hydrosols.",
    featuredProductImage: "/images/product-botanical.jpg",
    featuredProductAlt: "Amber glass barrier serum by Verdant Apothecary",
    activeListingsLabel: "19 apothecary blends",
  },
  {
    id: "seller-alder",
    name: "Alder Studio",
    handle: "@alderworkspace",
    location: "Minneapolis, Minnesota",
    foundedYear: "Est. 2020",
    specialty: "Architectural wood & brass objects",
    ecoPledge: "FSC domestic hardwood offcuts",
    story:
      "Quiet desk essentials milled from sustainably felled white oak and finished solely with raw linseed and beeswax.",
    featuredProductImage: "/images/product-desk.jpg",
    featuredProductAlt: "White oak desk organizer tray by Alder Studio",
    activeListingsLabel: "11 desk objects",
  },
];

export const ECO_PILLARS: readonly EcoPillar[] = [
  {
    id: "eco-packaging",
    metric: "100%",
    title: "Plastic-Free Fulfillment",
    description:
      "Every StoreSide merchant ships in unbleached kraft, compostable paper tape, and reusable cotton pouches.",
  },
  {
    id: "eco-transparent",
    metric: "Verified",
    title: "Material Provenance",
    description:
      "Clear material badges highlight FSC timber, GOTS organic fibers, reclaimed clay, and refillable glass.",
  },
  {
    id: "eco-carbon",
    metric: "Local-First",
    title: "Shorter Fulfillment Routes",
    description:
      "Shop directly from independent regional makers instead of multi-hop warehouse distribution.",
  },
];

export const FOOTER_COLUMNS: readonly FooterColumn[] = [
  {
    heading: "Shop Goods",
    links: [
      { label: "Ceramics & Tableware", href: "#featured-products" },
      { label: "Organic Textiles", href: "#featured-products" },
      { label: "Botanical Care", href: "#featured-products" },
      { label: "Everyday Carry", href: "#featured-products" },
      { label: "Trending Collections", href: "#collections" },
    ],
  },
  {
    heading: "Independent Sellers",
    links: [
      { label: "Explore Maker Stores", href: "#sellers" },
      { label: "Open Your Storefront", href: "#newsletter" },
      { label: "Multi-Tenant Storefronts", href: "#sellers" },
      { label: "Transparent Pricing", href: "#sustainability" },
    ],
  },
  {
    heading: "Sustainability",
    links: [
      { label: "Plastic-Free Standard", href: "#sustainability" },
      { label: "Material Verification", href: "#sustainability" },
      { label: "Refill & Repair Culture", href: "#collections" },
      { label: "Carbon-Aware Shipping", href: "#sustainability" },
    ],
  },
  {
    heading: "Customer Care",
    links: [
      { label: "Shipping & Delivery", href: "#sustainability" },
      { label: "Returns & Repairs", href: "#featured-products" },
      { label: "Accessibility Commitment", href: "#footer" },
      { label: "Contact StoreSide", href: "#newsletter" },
    ],
  },
];
