import type {
  PriceRangeId,
  Product,
  ProductSortOption,
} from "@/types/catalog";

export const PRICE_RANGE_OPTIONS: readonly {
  id: PriceRangeId;
  label: string;
}[] = [
  { id: "all", label: "All Prices" },
  { id: "under-50", label: "Under $50" },
  { id: "50-85", label: "$50 – $85" },
  { id: "over-85", label: "Over $85" },
];

export const SORT_OPTIONS: readonly {
  id: ProductSortOption;
  label: string;
}[] = [
  { id: "popular", label: "Most Popular" },
  { id: "newest", label: "Newest Arrivals" },
  { id: "price-asc", label: "Price: Low to High" },
  { id: "price-desc", label: "Price: High to Low" },
];

/**
 * Static demonstration catalog for StoreSide Phase 2.
 * Structured to map cleanly to future REST /api/v1 product contracts.
 */
export const CATALOG_PRODUCTS: readonly Product[] = [
  {
    id: "prod-stoneware-carafe",
    slug: "kyoto-speckled-pour-over-set",
    name: "Speckled Stoneware Pour-Over Set",
    category: "tableware",
    categoryLabel: "Ceramics & Tableware",
    storeName: "Hearth & Kiln",
    storeHandle: "@hearthandkiln",
    storeLocation: "Portland, OR",
    storeEcoPledge: "100% reclaimed studio clay & solar kiln firing",
    priceCents: 6800,
    rating: "4.9",
    reviewCount: 84,
    popularityScore: 95,
    createdAt: "2026-11-26T10:00:00Z",
    ecoBadge: "Reclaimed Clay",
    materialNote: "Lead-free mineral glaze",
    shortDescription:
      "Wheel-thrown dripper, carafe, and tasting cup crafted from recycled stoneware trimmings.",
    description:
      "Thrown in small weekly batches at Hearth & Kiln, this pour-over set pairs a wide-ribbed cone dripper with a heat-retaining stoneware server and matching cup. Each vessel is dipped in an iron-speckled matte mineral glaze that highlights natural clay variations.",
    sustainabilityHighlights: [
      "Formulated from 100% reclaimed workshop stoneware clay",
      "Fired in a solar-assisted electric kiln",
      "Ships plastic-free in molded recycled pulp sleeves",
    ],
    specs: [
      { label: "Capacity", value: "420 ml server · 180 ml cup" },
      { label: "Filter Fit", value: "Standard #02 unbleached paper cones" },
      { label: "Care", value: "Dishwasher safe; warm hand wash recommended" },
    ],
    stockCount: 14,
    imageSrc: "/images/product-ceramic.jpg",
    imageAlt:
      "Handmade speckled stoneware pour-over coffee carafe and cup on travertine",
    gallery: [
      {
        src: "/images/product-ceramic.jpg",
        alt: "Speckled stoneware pour-over carafe and matching cup on travertine",
        label: "Studio set",
      },
      {
        src: "/images/hero-showcase.jpg",
        alt: "Ceramic stoneware alongside curated eco-friendly studio objects",
        label: "Atelier pairing",
      },
      {
        src: "/images/eco-atelier.jpg",
        alt: "Plastic-free recycled kraft box and cotton twine parcel packaging",
        label: "Packaging",
      },
    ],
    isNew: true,
    isFeatured: true,
  },
  {
    id: "prod-waxed-tote",
    slug: "moss-canvas-cork-market-tote",
    name: "Moss Canvas & Cork Market Tote",
    category: "carry",
    categoryLabel: "Everyday Carry",
    storeName: "Timber & Fold",
    storeHandle: "@timberandfold",
    storeLocation: "Asheville, NC",
    storeEcoPledge: "Lifetime seam repair guarantee",
    priceCents: 9400,
    compareAtCents: 11200,
    rating: "4.8",
    reviewCount: 61,
    popularityScore: 91,
    createdAt: "2026-10-18T10:00:00Z",
    ecoBadge: "Plant-Waxed",
    materialNote: "GOTS organic cotton + cork",
    shortDescription:
      "Water-resistant everyday carryall reinforced with harvested Mediterranean cork base and straps.",
    description:
      "Built for farmers markets, studio commutes, and weekend errands, this structured tote combines 18oz organic cotton duck treated with plant-based candelilla wax and a wipe-clean cork base that stands upright on its own.",
    sustainabilityHighlights: [
      "Petroleum-free plant wax finish instead of synthetic waterproofing",
      "Sustainably debarked Mediterranean cork trim",
      "Backed by Timber & Fold's lifetime stitch repair program",
    ],
    specs: [
      { label: "Dimensions", value: "40 cm W × 32 cm H × 15 cm D" },
      { label: "Capacity", value: "18 liters · fits 15-inch laptop" },
      { label: "Hardware", value: "Solid antique brass rivets" },
    ],
    stockCount: 9,
    imageSrc: "/images/product-tote.jpg",
    imageAlt:
      "Structured moss-green waxed canvas tote bag with cork base and straps",
    gallery: [
      {
        src: "/images/product-tote.jpg",
        alt: "Moss-green waxed canvas tote bag standing upright",
        label: "Front angle",
      },
      {
        src: "/images/hero-showcase.jpg",
        alt: "Olive linen and canvas carry goods on warm limestone",
        label: "In studio",
      },
      {
        src: "/images/eco-atelier.jpg",
        alt: "Reusable cotton pouches and plastic-free shipping box",
        label: "Fulfillment",
      },
    ],
    isFeatured: true,
  },
  {
    id: "prod-oak-desk-tray",
    slug: "ash-oak-modular-desk-tray",
    name: "White Oak Desk Valet & Pen Cup",
    category: "workspace",
    categoryLabel: "Workspace & Wood",
    storeName: "Alder Studio",
    storeHandle: "@alderworkspace",
    storeLocation: "Minneapolis, MN",
    storeEcoPledge: "FSC domestic hardwood offcuts",
    priceCents: 7600,
    rating: "4.9",
    reviewCount: 47,
    popularityScore: 86,
    createdAt: "2026-11-28T10:00:00Z",
    ecoBadge: "FSC Certified",
    materialNote: "Beeswax oil hand finish",
    shortDescription:
      "Milled solid white oak valet paired with a matte sage stoneware pen cup.",
    description:
      "Designed to bring calm order to daily work surfaces, this desk valet is CNC-milled and hand-sanded from FSC-certified domestic white oak offcuts, sealed purely with raw linseed oil and local beeswax. Includes the matching matte sage ceramic cylinder.",
    sustainabilityHighlights: [
      "Crafted from furniture-grade hardwood offcuts",
      "Zero VOCs, polyurethane, or synthetic lacquer",
      "Paired ceramic cup fired with low-temperature natural oxide glaze",
    ],
    specs: [
      { label: "Tray Footprint", value: "26 cm × 18 cm × 2.8 cm" },
      { label: "Materials", value: "FSC White Oak & Stoneware" },
      { label: "Origin", value: "Hand-finished in Minneapolis" },
    ],
    stockCount: 4,
    imageSrc: "/images/product-desk.jpg",
    imageAlt:
      "Solid white oak desk organizer tray with matte sage pen cup and brass weight",
    gallery: [
      {
        src: "/images/product-desk.jpg",
        alt: "White oak desk tray with sage pen cup and brass paperweight",
        label: "Full desk set",
      },
      {
        src: "/images/product-ceramic.jpg",
        alt: "Stoneware texture and mineral glaze finish detail",
        label: "Ceramic craft",
      },
    ],
    isNew: true,
    isFeatured: true,
  },
  {
    id: "prod-matcha-ritual",
    slug: "forest-glaze-matcha-chawan-set",
    name: "Forest Glaze Matcha Chawan & Whisk",
    category: "tea",
    categoryLabel: "Tea & Pantry",
    storeName: "Studio Kura",
    storeHandle: "@studiokura",
    storeLocation: "Seattle, WA",
    storeEcoPledge: "Biodegradable bamboo & mineral glazes",
    priceCents: 8200,
    rating: "5.0",
    reviewCount: 112,
    popularityScore: 99,
    createdAt: "2026-11-10T10:00:00Z",
    ecoBadge: "Small Batch",
    materialNote: "Wild-harvested bamboo whisk",
    shortDescription:
      "Deep moss-glazed matcha bowl paired with an 80-prong bamboo chasen and carved scoop.",
    description:
      "Shaped for comfortable two-handed warmth and effortless whisking, the Forest Glaze Chawan features a textured moss-green glaze with warm raw clay accents along the foot ring. Complete with a hand-split 80-prong bamboo whisk and chashaku tea scoop.",
    sustainabilityHighlights: [
      "Unbleached wild-harvested bamboo tools",
      "Heavy-metal-free ash and mineral glaze",
      "Packed in reusable linen wrap and recyclable kraft box",
    ],
    specs: [
      { label: "Bowl Diameter", value: "12.5 cm × 7.5 cm H" },
      { label: "Included", value: "Chawan bowl, 80-prong whisk, scoop" },
      { label: "Care", value: "Rinse whisk in warm water and air dry" },
    ],
    stockCount: 11,
    imageSrc: "/images/product-tea.jpg",
    imageAlt:
      "Matte moss-green glazed matcha bowl with bamboo whisk and scoop on wood",
    gallery: [
      {
        src: "/images/product-tea.jpg",
        alt: "Matcha bowl, bamboo whisk, and scoop arranged on ash board",
        label: "Ritual set",
      },
      {
        src: "/images/product-linen.jpg",
        alt: "Unbleached woven linen storage pouches for tea tools",
        label: "Linen wrap",
      },
    ],
    isFeatured: true,
  },
  {
    id: "prod-botanical-elixir",
    slug: "cold-pressed-meadow-barrier-oil",
    name: "Cold-Pressed Meadow Barrier Oil",
    category: "skincare",
    categoryLabel: "Botanical Care",
    storeName: "Verdant Apothecary",
    storeHandle: "@verdantbotanicals",
    storeLocation: "Burlington, VT",
    storeEcoPledge: "Closed-loop glass refill program",
    priceCents: 4400,
    rating: "4.9",
    reviewCount: 93,
    popularityScore: 94,
    createdAt: "2026-11-20T10:00:00Z",
    ecoBadge: "Refillable Glass",
    materialNote: "Recycled amber glass + cork",
    shortDescription:
      "Waterless facial oil with organic meadowfoam, oat kernel, and calendula extract.",
    description:
      "Pressed at low temperatures to preserve delicate fatty acids and antioxidants, this soothing barrier oil restores dry skin without silicones, synthetic fragrance, or water dilution. Housed in UV-protective recycled amber glass with a natural cork collar.",
    sustainabilityHighlights: [
      "Waterless concentrated formula lowers shipping weight",
      "100% recycled amber glass bottle with cork collar",
      "Free of synthetic fragrance, parabens, and microplastics",
    ],
    specs: [
      { label: "Volume", value: "50 ml / 1.7 fl oz" },
      { label: "Key Botanicals", value: "Meadowfoam, Oat Kernel, Calendula" },
      { label: "Shelf Life", value: "12 months from pressing" },
    ],
    stockCount: 18,
    imageSrc: "/images/product-botanical.jpg",
    imageAlt: "Amber glass skincare dropper bottle with cork collar on limestone",
    gallery: [
      {
        src: "/images/product-botanical.jpg",
        alt: "Amber glass skincare dropper bottle beside carved walnut bowl",
        label: "50 ml bottle",
      },
      {
        src: "/images/hero-showcase.jpg",
        alt: "Botanical serum displayed in sunlit studio flatlay",
        label: "Studio view",
      },
    ],
    isFeatured: true,
  },
  {
    id: "prod-linen-pouches",
    slug: "undyed-flax-pantry-pouch-trio",
    name: "Undyed Belgian Linen Pouch Trio",
    category: "textiles",
    categoryLabel: "Organic Textiles",
    storeName: "Oat & Loom",
    storeHandle: "@oatandloom",
    storeLocation: "Eugene, OR",
    storeEcoPledge: "Zero-dye & zero-bleach flax weaving",
    priceCents: 3600,
    rating: "4.8",
    reviewCount: 52,
    popularityScore: 88,
    createdAt: "2026-11-05T10:00:00Z",
    ecoBadge: "Zero Dye",
    materialNote: "100% European flax linen",
    shortDescription:
      "Three breathable unbleached drawstring bags for bulk pantry goods, produce, or travel.",
    description:
      "Woven from long-staple European flax left completely undyed in its warm natural oat shade, this trio of drawstring pouches softens with every wash. Ideal for dry pantry staples, crusty loaves, or organizing garments Plastic-free.",
    sustainabilityHighlights: [
      "Unbleached, undyed flax uses 80% less water in processing",
      "Double-stitched French seams built for years of washing",
      "Compostable raw cotton drawstrings",
    ],
    specs: [
      { label: "Set Sizes", value: "Small (18×24), Medium (25×32), Large (32×40 cm)" },
      { label: "Fabric Weight", value: "210 gsm heavyweight flax linen" },
      { label: "Care", value: "Machine wash cold, line dry" },
    ],
    stockCount: 22,
    imageSrc: "/images/product-linen.jpg",
    imageAlt:
      "Two undyed textured organic linen drawstring pouches with cotton cords",
    gallery: [
      {
        src: "/images/product-linen.jpg",
        alt: "Textured organic linen drawstring pouches with cotton cords",
        label: "Weave detail",
      },
      {
        src: "/images/eco-atelier.jpg",
        alt: "Linen drawstring bags alongside kraft gift parcel",
        label: "Gift pairing",
      },
    ],
    isFeatured: true,
  },
  {
    id: "prod-limestone-vase",
    slug: "eucalyptus-speckled-stoneware-vase",
    name: "Raw Rim Stoneware Table Vase",
    category: "tableware",
    categoryLabel: "Ceramics & Tableware",
    storeName: "Hearth & Kiln",
    storeHandle: "@hearthandkiln",
    storeLocation: "Portland, OR",
    storeEcoPledge: "100% reclaimed studio clay & solar kiln firing",
    priceCents: 5800,
    rating: "4.9",
    reviewCount: 39,
    popularityScore: 81,
    createdAt: "2026-11-30T10:00:00Z",
    ecoBadge: "Reclaimed Clay",
    materialNote: "Speckled buff stoneware",
    shortDescription:
      "Tapered stoneware pitcher-vase shaped for dried eucalyptus, olive stems, or wild branches.",
    description:
      "A calm centerpiece vessel finished with a soft satin cream glaze over iron-rich clay. Subtle throwing rings give each piece an unmistakable hand-formed silhouette.",
    sustainabilityHighlights: [
      "Glaze reclaimed from studio rinse water capture",
      "Watertight interior firing without toxic sealants",
      "Zero foam peanuts—cushioned with shredded corrugated kraft",
    ],
    specs: [
      { label: "Height", value: "21 cm · 9 cm opening" },
      { label: "Finish", value: "Satin speckled limestone glaze" },
      { label: "Weight", value: "840 g" },
    ],
    stockCount: 7,
    imageSrc: "/images/hero-showcase.jpg",
    imageAlt: "Speckled stoneware vase holding eucalyptus stems in sunlit studio",
    gallery: [
      {
        src: "/images/hero-showcase.jpg",
        alt: "Speckled stoneware vase with eucalyptus on sunlit limestone",
        label: "Styled view",
      },
      {
        src: "/images/product-ceramic.jpg",
        alt: "Matching speckled glaze stoneware finish",
        label: "Glaze finish",
      },
    ],
    isNew: true,
  },
  {
    id: "prod-walnut-serving-bowl",
    slug: "hand-turned-ash-walnut-bowl",
    name: "Hand-Turned Walnut & Oak Valet Bowl",
    category: "workspace",
    categoryLabel: "Workspace & Wood",
    storeName: "Alder Studio",
    storeHandle: "@alderworkspace",
    storeLocation: "Minneapolis, MN",
    storeEcoPledge: "FSC domestic hardwood offcuts",
    priceCents: 8800,
    rating: "4.9",
    reviewCount: 28,
    popularityScore: 78,
    createdAt: "2026-10-25T10:00:00Z",
    ecoBadge: "Salvaged Timber",
    materialNote: "Food-safe raw walnut oil",
    shortDescription:
      "Lathe-turned hardwood catchall and dry serving bowl showcasing continuous grain.",
    description:
      "Turned from storm-felled Midwest black walnut, this generous low-profile bowl works effortlessly on a dining table for seasonal fruit or on an entryway console for everyday essentials.",
    sustainabilityHighlights: [
      "Milled exclusively from storm-salvaged urban trees",
      "Conditioned with 100% food-safe raw oil",
      "Built for generational re-oiling and repair",
    ],
    specs: [
      { label: "Diameter", value: "24 cm × 7 cm H" },
      { label: "Timber", value: "Salvaged American Black Walnut" },
      { label: "Care", value: "Wipe damp; condition quarterly with wax" },
    ],
    stockCount: 3,
    imageSrc: "/images/hero-showcase.jpg",
    imageAlt: "Carved wooden serving bowl beside ceramic and botanical objects",
    gallery: [
      {
        src: "/images/hero-showcase.jpg",
        alt: "Hand-turned walnut bowl on sunlit limestone slab",
        label: "Bowl view",
      },
      {
        src: "/images/product-desk.jpg",
        alt: "Matching natural hardwood studio craftsmanship",
        label: "Grain craft",
      },
    ],
  },
  {
    id: "prod-botanical-refill-kit",
    slug: "plastic-free-apothecary-gift-box",
    name: "Botanical Refill & Linen Gift Parcel",
    category: "skincare",
    categoryLabel: "Botanical Care",
    storeName: "Verdant Apothecary",
    storeHandle: "@verdantbotanicals",
    storeLocation: "Burlington, VT",
    storeEcoPledge: "Closed-loop glass refill program",
    priceCents: 6400,
    compareAtCents: 7400,
    rating: "4.8",
    reviewCount: 41,
    popularityScore: 84,
    createdAt: "2026-11-29T10:00:00Z",
    ecoBadge: "Zero Waste Gift",
    materialNote: "Kraft box + cotton dust bags",
    shortDescription:
      "Thoughtfully wrapped self-care gift bundle in unbleached kraft, twine, and two linen bags.",
    description:
      "Ready to send directly to someone special without wrapping paper waste. Pairs Verdant's travel-friendly botanical care duo with two reusable woven cotton drawstring bags tied in natural twine and dried sage.",
    sustainabilityHighlights: [
      "Zero tape or glossy laminated gift wrap",
      "Reusable woven cotton travel bags included",
      "Carbon-measured ground fulfillment from Vermont",
    ],
    specs: [
      { label: "Contents", value: "30 ml serum, botanical balm, 2 cotton bags" },
      { label: "Wrapping", value: "100% post-consumer unbleached kraft" },
      { label: "Gift Note", value: "Hand-stamped recycled card included" },
    ],
    stockCount: 12,
    imageSrc: "/images/eco-atelier.jpg",
    imageAlt:
      "Kraft gift box tied with cotton twine, dried sage, and reusable cotton bags",
    gallery: [
      {
        src: "/images/eco-atelier.jpg",
        alt: "Zero-waste kraft gift parcel and woven cotton drawstring bags",
        label: "Gift parcel",
      },
      {
        src: "/images/product-botanical.jpg",
        alt: "Amber glass botanical oil dropper bottle",
        label: "Serum detail",
      },
    ],
    isNew: true,
  },
  {
    id: "prod-olive-linen-tote",
    slug: "washed-olive-flax-market-carryall",
    name: "Washed Olive Flax Market Carryall",
    category: "carry",
    categoryLabel: "Everyday Carry",
    storeName: "Oat & Loom",
    storeHandle: "@oatandloom",
    storeLocation: "Eugene, OR",
    storeEcoPledge: "OEKO-TEX plant-dyed European flax",
    priceCents: 4900,
    rating: "4.7",
    reviewCount: 34,
    popularityScore: 76,
    createdAt: "2026-10-08T10:00:00Z",
    ecoBadge: "Botanical Dye",
    materialNote: "Stonewashed flax + leather tabs",
    shortDescription:
      "Featherlight foldable shoulder bag woven from plant-dyed olive linen.",
    description:
      "Folds flat into a pocket or glovebox yet expands generously for bakery runs, library books, and fresh greens. Dyed in small vats using mineral-safe botanical pigments.",
    sustainabilityHighlights: [
      "Foldable design replaces dozens of disposable totes",
      "Vegetable-tanned strap reinforcement tabs",
      "Biodegradable natural linen body",
    ],
    specs: [
      { label: "Dimensions", value: "42 cm W × 38 cm H" },
      { label: "Strap Drop", value: "28 cm comfortable shoulder fit" },
      { label: "Weight", value: "190 g ultra-lightweight" },
    ],
    stockCount: 16,
    imageSrc: "/images/hero-showcase.jpg",
    imageAlt: "Folded olive-green organic linen market tote on limestone",
    gallery: [
      {
        src: "/images/hero-showcase.jpg",
        alt: "Washed olive organic linen market tote with reinforced straps",
        label: "Linen texture",
      },
      {
        src: "/images/product-linen.jpg",
        alt: "Natural undyed Belgian linen weave companion pouches",
        label: "Matching weave",
      },
    ],
  },
  {
    id: "prod-organic-linen-napkins",
    slug: "heirloom-oatmeal-linen-napkin-set",
    name: "Heirloom Oatmeal Linen Napkin Set (4)",
    category: "textiles",
    categoryLabel: "Organic Textiles",
    storeName: "Oat & Loom",
    storeHandle: "@oatandloom",
    storeLocation: "Eugene, OR",
    storeEcoPledge: "Zero-dye & zero-bleach flax weaving",
    priceCents: 4600,
    rating: "4.9",
    reviewCount: 45,
    popularityScore: 82,
    createdAt: "2026-11-12T10:00:00Z",
    ecoBadge: "Heirloom Flax",
    materialNote: "Pre-washed 195 gsm linen",
    shortDescription:
      "Set of four mitered-corner dining napkins woven to replace paper towels at every meal.",
    description:
      "Pre-washed with natural enzymes for an inviting drape straight out of the parcel. Wide mitered hems keep their crisp geometry wash after wash.",
    sustainabilityHighlights: [
      "Replaces single-use paper napkins",
      "Oeko-Tex Standard 100 flax yarns",
      "Packed with cotton ribbon—no plastic polybags",
    ],
    specs: [
      { label: "Set Count", value: "4 napkins (45 cm × 45 cm each)" },
      { label: "Material", value: "100% pre-washed European flax" },
      { label: "Care", value: "Machine wash gentle, tumble low" },
    ],
    stockCount: 0,
    imageSrc: "/images/product-linen.jpg",
    imageAlt: "Textured natural oat flax textile weave",
    gallery: [
      {
        src: "/images/product-linen.jpg",
        alt: "Natural oat Belgian flax linen texture",
        label: "Fabric weave",
      },
      {
        src: "/images/eco-atelier.jpg",
        alt: "Cotton ribbon and unbleached kraft packaging",
        label: "Packaging",
      },
    ],
  },
  {
    id: "prod-bamboo-tea-tray",
    slug: "carved-ash-chasen-tea-board",
    name: "Carved Ash Tea Preparation Board",
    category: "tea",
    categoryLabel: "Tea & Pantry",
    storeName: "Studio Kura",
    storeHandle: "@studiokura",
    storeLocation: "Seattle, WA",
    storeEcoPledge: "Biodegradable bamboo & kiln-dried ash",
    priceCents: 5400,
    rating: "4.8",
    reviewCount: 29,
    popularityScore: 79,
    createdAt: "2026-11-24T10:00:00Z",
    ecoBadge: "Kiln-Dried Ash",
    materialNote: "Hand-planed solid ash wood",
    shortDescription:
      "Minimalist serving board sized for a chawan bowl, teapot, and tea tools.",
    description:
      "Planed from sustainably harvested Pacific Northwest ash wood with subtly chamfered underside edges so the board lifts cleanly off the table during tea service.",
    sustainabilityHighlights: [
      "Zero synthetic stains—natural wood tone only",
      "Sourced from managed regional timber cooperatives",
      "Pairs directly with Studio Kura ceramic bowls",
    ],
    specs: [
      { label: "Dimensions", value: "30 cm × 18 cm × 1.8 cm" },
      { label: "Timber", value: "Solid Pacific Ash" },
      { label: "Care", value: "Wipe dry after tea service; do not soak" },
    ],
    stockCount: 8,
    imageSrc: "/images/product-tea.jpg",
    imageAlt: "Carved solid ash wood tea board with matcha bowl and whisk",
    gallery: [
      {
        src: "/images/product-tea.jpg",
        alt: "Ash wood tea preparation board with ceramic bowl and bamboo tools",
        label: "In tea service",
      },
      {
        src: "/images/product-desk.jpg",
        alt: "Hand-planed natural hardwood grain finish",
        label: "Wood detail",
      },
    ],
  },
];

/** Subset shown on the homepage Featured Goods showcase. */
export const FEATURED_PRODUCTS: readonly Product[] = CATALOG_PRODUCTS.filter(
  (product) => product.isFeatured
);

export function getAllProducts(): readonly Product[] {
  return CATALOG_PRODUCTS;
}

export function getProductBySlug(slug: string): Product | undefined {
  return CATALOG_PRODUCTS.find((product) => product.slug === slug);
}

export function getRelatedProducts(
  product: Product,
  limit = 3
): Product[] {
  const sameCategory = CATALOG_PRODUCTS.filter(
    (item) => item.id !== product.id && item.category === product.category
  );
  const others = CATALOG_PRODUCTS.filter(
    (item) => item.id !== product.id && item.category !== product.category
  );
  return [...sameCategory, ...others].slice(0, limit);
}
