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
  sortBy: "newest",
  inStockOnly: false,
};

export const VALID_PRICE_RANGES: readonly PriceRangeId[] = [
  "all",
  "under-50",
  "50-85",
  "over-85",
];

export const VALID_SORT_OPTIONS: readonly ProductSortOption[] = [
  "newest",
  "popular",
  "price-asc",
  "price-desc",
];

export const INR_PRICE_RANGE_BOUNDS: Record<
  PriceRangeId,
  { label: string; minPrice?: number; maxPrice?: number }
> = {
  all: { label: "All Prices" },
  "under-50": { label: "Under ₹1,000", maxPrice: 1000 },
  "50-85": { label: "₹1,000 – ₹3,000", minPrice: 1000, maxPrice: 3000 },
  "over-85": { label: "Over ₹3,000", minPrice: 3000 },
};

export function normalizeCategorySlug(value: string | null): CategorySlug {
  const trimmed = value?.trim().toLowerCase();
  if (!trimmed || trimmed === "all") {
    return "all";
  }
  return trimmed;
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
  return "newest";
}

function matchesPriceRange(
  priceCents: number,
  priceRange: PriceRangeId
): boolean {
  switch (priceRange) {
    case "under-50":
      return priceCents < 100000;
    case "50-85":
      return priceCents >= 100000 && priceCents <= 300000;
    case "over-85":
      return priceCents > 300000;
    case "all":
    default:
      return true;
  }
}

/** Pure filter + sort helper for fallback/in-memory product arrays. */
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
      case "popular":
      default:
        return (
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
    }
  });
}

/** Build a clean /products URL preserving only non-default query parameters. */
export function buildProductsUrl(
  partial: Partial<ProductFilterState> & {
    store?: string;
    page?: number;
  }
): string {
  const params = new URLSearchParams();

  if (partial.query && partial.query.trim()) {
    params.set("q", partial.query.trim());
  }
  if (partial.category && partial.category !== "all") {
    params.set("category", partial.category);
  }
  if (partial.store && partial.store.trim()) {
    params.set("store", partial.store.trim());
  }
  if (partial.priceRange && partial.priceRange !== "all") {
    params.set("price", partial.priceRange);
  }
  if (partial.sortBy && partial.sortBy !== "newest") {
    params.set("sort", partial.sortBy);
  }
  if (partial.inStockOnly) {
    params.set("inStock", "1");
  }
  if (partial.page && partial.page > 1) {
    params.set("page", String(partial.page));
  }

  const queryString = params.toString();
  return queryString ? `/products?${queryString}` : "/products";
}

export function getStockStatusInfo(
  stockCount: number,
  availableStock?: number | null
): {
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
  if (availableStock === null) {
    return {
      label: "In stock & ready to ship",
      tone: "in-stock",
      available: true,
    };
  }
  if (stockCount <= 5) {
    return {
      label: `Low stock — only ${stockCount} left`,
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
