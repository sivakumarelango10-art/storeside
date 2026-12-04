import type {
  CategorySlug,
  PriceRangeId,
  Product,
  ProductFilterState,
  ProductSortOption,
} from "@/types/catalog";

export const DEFAULT_PRODUCT_FILTERS: ProductFilterState = {
  query: "",
  category: "all",
  priceRange: "all",
  sortBy: "popular",
  inStockOnly: false,
};

export const VALID_CATEGORIES: readonly CategorySlug[] = [
  "all",
  "tableware",
  "textiles",
  "skincare",
  "carry",
  "workspace",
  "tea",
];

export const VALID_PRICE_RANGES: readonly PriceRangeId[] = [
  "all",
  "under-50",
  "50-85",
  "over-85",
];

export const VALID_SORT_OPTIONS: readonly ProductSortOption[] = [
  "popular",
  "newest",
  "price-asc",
  "price-desc",
];

export function normalizeCategorySlug(value: string | null): CategorySlug {
  if (value && (VALID_CATEGORIES as readonly string[]).includes(value)) {
    return value as CategorySlug;
  }
  return "all";
}

export function normalizePriceRange(value: string | null): PriceRangeId {
  if (value && (VALID_PRICE_RANGES as readonly string[]).includes(value)) {
    return value as PriceRangeId;
  }
  return "all";
}

export function normalizeSortOption(value: string | null): ProductSortOption {
  if (value && (VALID_SORT_OPTIONS as readonly string[]).includes(value)) {
    return value as ProductSortOption;
  }
  return "popular";
}

function matchesPriceRange(
  priceCents: number,
  priceRange: PriceRangeId
): boolean {
  switch (priceRange) {
    case "under-50":
      return priceCents < 5000;
    case "50-85":
      return priceCents >= 5000 && priceCents <= 8500;
    case "over-85":
      return priceCents > 8500;
    case "all":
    default:
      return true;
  }
}

/** Pure filter + sort pipeline shared by search, homepage, and /products. */
export function filterAndSortProducts(
  products: readonly Product[],
  filters: ProductFilterState
): Product[] {
  const normalizedQuery = filters.query.trim().toLowerCase();

  const filtered = products.filter((product) => {
    if (
      filters.category !== "all" &&
      product.category !== filters.category
    ) {
      return false;
    }

    if (!matchesPriceRange(product.priceCents, filters.priceRange)) {
      return false;
    }

    if (filters.inStockOnly && product.stockCount <= 0) {
      return false;
    }

    if (!normalizedQuery) {
      return true;
    }

    return (
      product.name.toLowerCase().includes(normalizedQuery) ||
      product.storeName.toLowerCase().includes(normalizedQuery) ||
      product.categoryLabel.toLowerCase().includes(normalizedQuery) ||
      product.ecoBadge.toLowerCase().includes(normalizedQuery) ||
      product.materialNote.toLowerCase().includes(normalizedQuery) ||
      product.shortDescription.toLowerCase().includes(normalizedQuery)
    );
  });

  return [...filtered].sort((a, b) => {
    switch (filters.sortBy) {
      case "price-asc":
        return a.priceCents - b.priceCents;
      case "price-desc":
        return b.priceCents - a.priceCents;
      case "newest":
        return (
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
      case "popular":
      default:
        return b.popularityScore - a.popularityScore;
    }
  });
}

/** Build a clean /products URL preserving only non-default query parameters. */
export function buildProductsUrl(
  partial: Partial<ProductFilterState>
): string {
  const params = new URLSearchParams();

  if (partial.query && partial.query.trim()) {
    params.set("q", partial.query.trim());
  }
  if (partial.category && partial.category !== "all") {
    params.set("category", partial.category);
  }
  if (partial.priceRange && partial.priceRange !== "all") {
    params.set("price", partial.priceRange);
  }
  if (partial.sortBy && partial.sortBy !== "popular") {
    params.set("sort", partial.sortBy);
  }
  if (partial.inStockOnly) {
    params.set("inStock", "1");
  }

  const queryString = params.toString();
  return queryString ? `/products?${queryString}` : "/products";
}

export function getStockStatusInfo(stockCount: number): {
  label: string;
  tone: "in-stock" | "low-stock" | "out-of-stock";
  available: boolean;
} {
  if (stockCount <= 0) {
    return {
      label: "Currently out of stock",
      tone: "out-of-stock",
      available: false,
    };
  }
  if (stockCount <= 5) {
    return {
      label: `Low stock — only ${stockCount} left in studio batch`,
      tone: "low-stock",
      available: true,
    };
  }
  return {
    label: `In stock (${stockCount} available to ship)`,
    tone: "in-stock",
    available: true,
  };
}
