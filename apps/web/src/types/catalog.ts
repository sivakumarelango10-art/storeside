/** Shared catalog, filtering, and storefront domain types for StoreSide. */

export type CategorySlug = string;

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

export interface ProductVariantView {
  id: string;
  title: string;
  sku: string;
  priceCents: number;
  compareAtCents?: number;
  options: Record<string, unknown>;
  isDefault: boolean;
  availableStock: number | null;
  inStock: boolean;
}

export interface ShoppingCategory {
  id: string;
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
  category: string;
  categoryLabel: string;
  storeId?: string;
  storeSlug?: string;
  storeName: string;
  storeHandle: string;
  storeLocation: string;
  storeEcoPledge: string;
  priceCents: number;
  compareAtCents?: number;
  currency?: string;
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
  inStock?: boolean;
  availableStock?: number | null;
  defaultVariantId?: string | null;
  variantId?: string;
  variantTitle?: string;
  sku?: string;
  variants?: ProductVariantView[];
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
  filterCategory: string;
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
