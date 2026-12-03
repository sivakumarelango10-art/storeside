/** Shared catalog, filtering, and storefront domain types for StoreSide. */

export type CategorySlug =
  | "all"
  | "tableware"
  | "textiles"
  | "skincare"
  | "carry"
  | "workspace"
  | "tea";

export type ProductSortOption =
  | "popular"
  | "newest"
  | "price-asc"
  | "price-desc";

export type PriceRangeId = "all" | "under-50" | "50-85" | "over-85";

export interface ProductImage {
  src: string;
  alt: string;
  label?: string;
}

export interface ProductSpec {
  label: string;
  value: string;
}

export interface ShoppingCategory {
  id: Exclude<CategorySlug, "all">;
  name: string;
  tagline: string;
  itemCountLabel: string;
  imageSrc: string;
  imageAlt: string;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  category: Exclude<CategorySlug, "all">;
  categoryLabel: string;
  storeName: string;
  storeHandle: string;
  storeLocation: string;
  storeEcoPledge: string;
  priceCents: number;
  compareAtCents?: number;
  rating: string;
  reviewCount: number;
  popularityScore: number;
  createdAt: string;
  ecoBadge: string;
  materialNote: string;
  shortDescription: string;
  description: string;
  sustainabilityHighlights: string[];
  specs: ProductSpec[];
  stockCount: number;
  imageSrc: string;
  imageAlt: string;
  gallery: ProductImage[];
  isNew?: boolean;
  isFeatured?: boolean;
}

/** Backward-compatible alias used by Phase 1 components. */
export type DemoProduct = Product;

export interface ProductFilterState {
  query: string;
  category: CategorySlug;
  priceRange: PriceRangeId;
  sortBy: ProductSortOption;
  inStockOnly: boolean;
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
