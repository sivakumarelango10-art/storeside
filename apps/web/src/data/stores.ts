import { CATALOG_PRODUCTS } from "@/data/catalog";
import type { Product } from "@/types/catalog";
import type { DemoStore, StoreSortOption } from "@/types/store";

export const STORE_SORT_OPTIONS: readonly {
  id: StoreSortOption;
  label: string;
}[] = [
  { id: "featured", label: "Featured First" },
  { id: "name-asc", label: "Name: A to Z" },
  { id: "name-desc", label: "Name: Z to A" },
];

/**
 * Frontend-only demonstration seller directory for StoreSide Phase 5.
 * Products are linked via productIds referencing CATALOG_PRODUCTS (no duplication).
 */
export const DEMO_STORES: readonly DemoStore[] = [
  {
    id: "seller-hearth-kiln",
    slug: "hearth-and-kiln",
    name: "Hearth & Kiln",
    handle: "@hearthandkiln",
    description:
      "Two-person ceramic studio firing small weekly batches of speckled stoneware using reclaimed clay trimmings.",
    logo: "/images/product-ceramic.jpg",
    logoAlt: "Hearth & Kiln stoneware studio emblem",
    banner: "/images/hero-showcase.jpg",
    bannerAlt: "Sunlit ceramic vessels and natural studio table at Hearth & Kiln",
    category: "tableware",
    categoryLabel: "Ceramics & Tableware",
    location: "Portland, Oregon",
    foundedYear: "Est. 2021",
    contactEmail: "studio@hearthkiln.storeside.demo",
    productIds: ["prod-stoneware-carafe", "prod-limestone-vase"],
    featured: true,
    ecoPledge: "100% reclaimed studio clay",
    sustainabilityHighlights: [
      "Clay trimmings recycled back into throwing batches",
      "Lead-free mineral oxide glazes mixed in-house",
      "Zero foam packaging—molded pulp and kraft only",
    ],
    about: {
      intro:
        "Founded in Southeast Portland, Hearth & Kiln shapes tactile everyday tableware built for slow morning rituals.",
      story:
        "Every pour-over server and table vase is wheel-thrown in micro-runs of 15 to 25 pieces. Rather than discarding trimmings or glaze rinse water, the studio filters and reclaims clay bodies to keep studio waste near zero.",
      highlights: [
        "Small-batch wheel-thrown stoneware",
        "Solar-assisted electric kiln firings",
        "Dishwasher-safe mineral finishes",
      ],
    },
    policies: {
      shipping:
        "Demo Shipping Policy: Orders dispatch within 2–3 business days in plastic-free molded pulp cartons.",
      returns:
        "Demo Return Policy: Unused ceramic pieces may be returned within 14 days in original recyclable packaging.",
      cancellation:
        "Demo Cancellation Policy: Demo orders can be cancelled prior to studio dispatch simulation.",
    },
  },
  {
    id: "seller-timber-fold",
    slug: "timber-and-fold",
    name: "Timber & Fold",
    handle: "@timberandfold",
    description:
      "Water-resistant everyday bags sewn from plant-waxed organic cotton duck and sustainably harvested Mediterranean cork.",
    logo: "/images/product-tote.jpg",
    logoAlt: "Timber & Fold waxed canvas carry emblem",
    banner: "/images/product-tote.jpg",
    bannerAlt: "Moss-green waxed canvas and cork tote by Timber & Fold",
    category: "carry",
    categoryLabel: "Everyday Carry",
    location: "Asheville, North Carolina",
    foundedYear: "Est. 2019",
    contactEmail: "workshop@timberfold.storeside.demo",
    productIds: ["prod-waxed-tote"],
    featured: true,
    ecoPledge: "Lifetime seam repair guarantee",
    sustainabilityHighlights: [
      "Petroleum-free candelilla plant wax waterproofing",
      "GOTS-certified organic cotton duck canvas",
      "Free lifetime stitch and rivet repair service",
    ],
    about: {
      intro:
        "Timber & Fold builds durable, repairable carry goods designed to replace synthetic nylon totes.",
      story:
        "From our Blue Ridge workshop, we cut and assemble structured totes with solid brass hardware and debarked cork bases that age gracefully with daily market and commute use.",
      highlights: [
        "Plant-based water-resistant canvas",
        "Renewable Mediterranean cork trim",
        "Repair-first studio warranty",
      ],
    },
    policies: {
      shipping:
        "Demo Shipping Policy: Ships flat-packed in unbleached kraft mailers within 2 business days.",
      returns:
        "Demo Return Policy: 30-day return window for unworn bags in original condition.",
      cancellation:
        "Demo Cancellation Policy: Cancellations accepted within 24 hours of demo order placement.",
    },
  },
  {
    id: "seller-verdant-apothecary",
    slug: "verdant-apothecary",
    name: "Verdant Apothecary",
    handle: "@verdantbotanicals",
    description:
      "Waterless botanical skin oils and refillable apothecary gifts formulated with cold-pressed organic seed oils.",
    logo: "/images/product-botanical.jpg",
    logoAlt: "Verdant Apothecary amber bottle emblem",
    banner: "/images/eco-atelier.jpg",
    bannerAlt: "Zero-waste botanical kraft parcel and cotton pouches",
    category: "skincare",
    categoryLabel: "Botanical Care",
    location: "Burlington, Vermont",
    foundedYear: "Est. 2022",
    contactEmail: "care@verdantapothecary.storeside.demo",
    productIds: ["prod-botanical-elixir", "prod-botanical-refill-kit"],
    featured: true,
    ecoPledge: "Closed-loop glass refill program",
    sustainabilityHighlights: [
      "Concentrated waterless botanical formulations",
      "100% recycled UV-protective amber glass",
      "Zero synthetic fragrance, silicones, or microplastics",
    ],
    about: {
      intro:
        "Verdant Apothecary crafts gentle, plant-derived skincare bottled exclusively in recyclable glass and natural cork.",
      story:
        "By omitting water fillers and plastic pumps, each small-batch blend stays potent without harsh preservatives and travels lighter across regional shipping routes.",
      highlights: [
        "Cold-pressed organic botanicals",
        "Plastic-free cork & glass packaging",
        "Reusable cotton gift wraps",
      ],
    },
    policies: {
      shipping:
        "Demo Shipping Policy: Packed in recycled kraft with natural cotton twine; ships within 1–2 business days.",
      returns:
        "Demo Return Policy: Unopened bottles eligible for demo return within 14 days of delivery.",
      cancellation:
        "Demo Cancellation Policy: Cancellations supported before parcel handoff.",
    },
  },
  {
    id: "seller-alder-studio",
    slug: "alder-studio",
    name: "Alder Studio",
    handle: "@alderworkspace",
    description:
      "Architectural desk organizers and hand-turned bowls milled from FSC white oak and storm-salvaged domestic walnut.",
    logo: "/images/product-desk.jpg",
    logoAlt: "Alder Studio white oak desk valet emblem",
    banner: "/images/product-desk.jpg",
    bannerAlt: "Solid white oak desk organizer and ceramic pen cup at Alder Studio",
    category: "workspace",
    categoryLabel: "Workspace & Wood",
    location: "Minneapolis, Minnesota",
    foundedYear: "Est. 2020",
    contactEmail: "hello@alderstudio.storeside.demo",
    productIds: ["prod-oak-desk-tray", "prod-walnut-serving-bowl"],
    featured: true,
    ecoPledge: "FSC domestic hardwood offcuts",
    sustainabilityHighlights: [
      "Furniture-grade offcuts & storm-salvaged timber",
      "Zero-VOC raw linseed oil and beeswax finish",
      "Heirloom construction designed for re-oiling",
    ],
    about: {
      intro:
        "Alder Studio partners with Midwest cabinetmakers to rescue short-length hardwood boards for quiet workspace objects.",
      story:
        "Every valet tray and lathe-turned catchall is sanded by hand and conditioned solely with plant oils and beeswax—never polyurethane or synthetic stains.",
      highlights: [
        "Reclaimed & FSC-certified hardwoods",
        "Zero-VOC natural wax finishes",
        "Paired with stoneware & solid brass",
      ],
    },
    policies: {
      shipping:
        "Demo Shipping Policy: Wrapped in honeycomb kraft paper and dispatched within 3 business days.",
      returns:
        "Demo Return Policy: 14-day demo return window for unused woodwork.",
      cancellation:
        "Demo Cancellation Policy: Demo orders may be cancelled prior to workshop packing.",
    },
  },
  {
    id: "seller-studio-kura",
    slug: "studio-kura",
    name: "Studio Kura",
    handle: "@studiokura",
    description:
      "Ceremonial matcha chawan bowls, wild-harvested bamboo whisks, and carved ash tea preparation boards.",
    logo: "/images/product-tea.jpg",
    logoAlt: "Studio Kura matcha bowl emblem",
    banner: "/images/product-tea.jpg",
    bannerAlt: "Forest-moss matcha bowl and bamboo whisk at Studio Kura",
    category: "tea",
    categoryLabel: "Tea & Pantry",
    location: "Seattle, Washington",
    foundedYear: "Est. 2021",
    contactEmail: "tea@studiokura.storeside.demo",
    productIds: ["prod-matcha-ritual", "prod-bamboo-tea-tray"],
    featured: false,
    ecoPledge: "Biodegradable bamboo & ash glazes",
    sustainabilityHighlights: [
      "Unbleached wild-harvested bamboo tea tools",
      "Heavy-metal-free wood-ash ceramic glazes",
      "Sustainably harvested Pacific Northwest ash wood",
    ],
    about: {
      intro:
        "Studio Kura designs calm tea-table essentials bridging traditional bamboo craft and Pacific Northwest ceramics.",
      story:
        "Each glazed chawan is shaped for balanced warmth in the hands, paired with hand-split whisks and solid ash boards free of synthetic lacquers.",
      highlights: [
        "80-prong hand-split bamboo chasen",
        "Natural ash & mineral glazes",
        "Linen-wrapped gift presentation",
      ],
    },
    policies: {
      shipping:
        "Demo Shipping Policy: Ships within 2 business days in compostable cushioned kraft.",
      returns:
        "Demo Return Policy: Unused tea ware eligible for demo return within 14 days.",
      cancellation:
        "Demo Cancellation Policy: Cancel anytime prior to simulated dispatch.",
    },
  },
  {
    id: "seller-oat-and-loom",
    slug: "oat-and-loom",
    name: "Oat & Loom",
    handle: "@oatandloom",
    description:
      "Unbleached European flax linen pouches, heirloom dining napkins, and botanical-dyed foldable market carryalls.",
    logo: "/images/product-linen.jpg",
    logoAlt: "Oat & Loom woven flax linen emblem",
    banner: "/images/product-linen.jpg",
    bannerAlt: "Undyed Belgian linen drawstring pouches by Oat & Loom",
    category: "textiles",
    categoryLabel: "Organic Textiles",
    location: "Eugene, Oregon",
    foundedYear: "Est. 2018",
    contactEmail: "loom@oatandloom.storeside.demo",
    productIds: [
      "prod-linen-pouches",
      "prod-olive-linen-tote",
      "prod-organic-linen-napkins",
    ],
    featured: false,
    ecoPledge: "Zero-dye & zero-bleach flax weaving",
    sustainabilityHighlights: [
      "Undyed European flax reduces water usage by 80%",
      "Double-stitched French seams for decades of washing",
      "Zero plastic polybags—tied with cotton ribbon",
    ],
    about: {
      intro:
        "Oat & Loom weaves low-impact home textiles and reusable pantry bags built to outlast disposable paper and plastic.",
      story:
        "Working exclusively with long-staple flax yarns, our Eugene workshop leaves most textiles in their raw oat tone and uses plant pigments for small olive-dyed batches.",
      highlights: [
        "Oeko-Tex certified European flax",
        "Plastic-free raw cotton drawstrings",
        "Machine-washable heirloom quality",
      ],
    },
    policies: {
      shipping:
        "Demo Shipping Policy: Dispatched within 1–2 business days in paper-only mailers.",
      returns:
        "Demo Return Policy: Unwashed textiles accepted within 30 days in demo preview.",
      cancellation:
        "Demo Cancellation Policy: Orders can be cancelled before fulfillment begins.",
    },
  },
];

export function getAllStores(): readonly DemoStore[] {
  return DEMO_STORES;
}

export function getStoreBySlug(slug: string): DemoStore | undefined {
  return DEMO_STORES.find((store) => store.slug === slug);
}

export function getStoreProducts(store: DemoStore): Product[] {
  const idSet = new Set(store.productIds);
  return CATALOG_PRODUCTS.filter((product) => idSet.has(product.id));
}

export function getStoreSlugByName(storeName: string): string | undefined {
  return DEMO_STORES.find(
    (store) => store.name.toLowerCase() === storeName.trim().toLowerCase()
  )?.slug;
}
