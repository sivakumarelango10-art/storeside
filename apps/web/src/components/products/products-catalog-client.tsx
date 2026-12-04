"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  PackageSearch,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { SORT_OPTIONS } from "@/data/catalog";
import { getApiErrorMessage } from "@/lib/api-client";
import {
  listStorefrontCategories,
  listStorefrontProducts,
  listStorefrontStores,
} from "@/lib/api/catalog";
import {
  flattenCategoriesBySlug,
  mapStorefrontSummaryToProduct,
} from "@/lib/catalog-mapper";
import {
  buildProductsUrl,
  DEFAULT_PRODUCT_FILTERS,
  INR_PRICE_RANGE_BOUNDS,
  normalizeCategorySlug,
  normalizePriceRange,
  normalizeSortOption,
} from "@/lib/catalog";
import type {
  PaginationMeta,
  PublicCategorySummary,
  PublicStoreSummary,
} from "@/types/api";
import type {
  CategorySlug,
  PriceRangeId,
  Product,
  ProductFilterState,
  ProductSortOption,
} from "@/types/catalog";
import { useStorefront } from "@/components/providers/storefront-provider";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ProductCard } from "@/components/home/product-card";
import { FilterPanel } from "@/components/products/filter-panel";

const PAGE_LIMIT = 12;

/** Interactive product listing page connected to GET /api/v1/storefront/products. */
export function ProductsCatalogClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { wishlistIds, toggleWishlist, addToBag } = useStorefront();

  const filtersFromUrl = React.useMemo<
    ProductFilterState & { storeSlug: string; page: number }
  >(() => {
    const rawPage = Number(searchParams.get("page") ?? "1");
    return {
      query: searchParams.get("q") ?? "",
      category: normalizeCategorySlug(searchParams.get("category")),
      storeSlug: (searchParams.get("store") ?? "").trim().toLowerCase(),
      priceRange: normalizePriceRange(searchParams.get("price")),
      sortBy: normalizeSortOption(searchParams.get("sort")),
      inStockOnly: searchParams.get("inStock") === "1",
      page: Number.isFinite(rawPage) && rawPage >= 1 ? Math.trunc(rawPage) : 1,
    };
  }, [searchParams]);

  const [draftQuery, setDraftQuery] = React.useState<string | null>(null);
  const searchInput = draftQuery ?? filtersFromUrl.query;
  const [mobileFiltersOpen, setMobileFiltersOpen] = React.useState(false);

  const [products, setProducts] = React.useState<Product[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta>({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 0,
  });
  const [categories, setCategories] = React.useState<PublicCategorySummary[]>(
    []
  );
  const [stores, setStores] = React.useState<PublicStoreSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileFiltersOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      listStorefrontCategories({}, controller.signal),
      listStorefrontStores({ page: 1, limit: 50 }, controller.signal),
    ])
      .then(([catTree, storeList]) => {
        const flat = flattenCategoriesBySlug(catTree);
        const deduped = new Map<string, PublicCategorySummary>();
        for (const cat of flat) {
          const existing = deduped.get(cat.slug);
          if (!existing) {
            deduped.set(cat.slug, { ...cat });
          } else {
            existing.productCount += cat.productCount;
          }
        }
        setCategories(Array.from(deduped.values()));
        setStores(storeList.items);
      })
      .catch(() => {
        // Catalog products query surfaces primary errors; sidebar metadata degrades gracefully.
      });
    return () => controller.abort();
  }, []);

  React.useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const priceBounds = INR_PRICE_RANGE_BOUNDS[filtersFromUrl.priceRange];

    void Promise.resolve()
      .then(async () => {
        if (!active) return;
        setLoading(true);
        setErrorMessage(null);
        const result = await listStorefrontProducts(
          {
            page: filtersFromUrl.page,
            limit: PAGE_LIMIT,
            q: filtersFromUrl.query.trim() || undefined,
            categorySlug:
              filtersFromUrl.category !== "all"
                ? filtersFromUrl.category
                : undefined,
            storeSlug: filtersFromUrl.storeSlug || undefined,
            minPrice: priceBounds.minPrice,
            maxPrice: priceBounds.maxPrice,
            inStock: filtersFromUrl.inStockOnly ? true : undefined,
            sort: filtersFromUrl.sortBy,
          },
          controller.signal
        );
        if (!active) return;
        setProducts(result.items.map(mapStorefrontSummaryToProduct));
        setMeta(result.meta);
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getApiErrorMessage(error));
          setProducts([]);
          setMeta({
            page: filtersFromUrl.page,
            limit: PAGE_LIMIT,
            total: 0,
            totalPages: 0,
          });
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [filtersFromUrl, reloadKey]);

  const updateUrlFilters = React.useCallback(
    (
      patch: Partial<ProductFilterState> & {
        storeSlug?: string;
        page?: number;
      }
    ) => {
      const next = {
        ...filtersFromUrl,
        ...patch,
        page: patch.page !== undefined ? patch.page : 1,
      };
      router.replace(
        buildProductsUrl({
          query: next.query,
          category: next.category,
          store: next.storeSlug,
          priceRange: next.priceRange,
          sortBy: next.sortBy,
          inStockOnly: next.inStockOnly,
          page: next.page,
        }),
        { scroll: false }
      );
    },
    [filtersFromUrl, router]
  );

  const activeFilterCount = React.useMemo(() => {
    let count = 0;
    if (filtersFromUrl.query.trim()) count += 1;
    if (filtersFromUrl.category !== "all") count += 1;
    if (filtersFromUrl.storeSlug) count += 1;
    if (filtersFromUrl.priceRange !== "all") count += 1;
    if (filtersFromUrl.inStockOnly) count += 1;
    return count;
  }, [filtersFromUrl]);

  const hasAnyModification =
    activeFilterCount > 0 || filtersFromUrl.sortBy !== "newest";

  const handleClearAll = () => {
    setDraftQuery(null);
    setMobileFiltersOpen(false);
    router.replace(buildProductsUrl(DEFAULT_PRODUCT_FILTERS), {
      scroll: false,
    });
  };

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDraftQuery(null);
    updateUrlFilters({ query: searchInput });
  };

  const activeCategoryLabel =
    categories.find((c) => c.slug === filtersFromUrl.category)?.name ??
    (filtersFromUrl.category === "all"
      ? "All Categories"
      : filtersFromUrl.category);

  const activeStoreLabel =
    stores.find((s) => s.slug === filtersFromUrl.storeSlug)?.name ??
    filtersFromUrl.storeSlug;

  const activePriceLabel =
    INR_PRICE_RANGE_BOUNDS[filtersFromUrl.priceRange].label;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          {
            label:
              filtersFromUrl.category === "all"
                ? "All Products"
                : activeCategoryLabel,
          },
        ]}
      />

      {/* Page Header */}
      <div className="flex flex-col justify-between gap-5 border-b border-linen pb-7 lg:flex-row lg:items-end">
        <div>
          <Badge variant="eco" className="mb-3">
            Independent StoreSide Catalog
          </Badge>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            {filtersFromUrl.category === "all"
              ? "All thoughtfully made goods"
              : activeCategoryLabel}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-secondary sm:text-base">
            Explore published small-batch goods across verified independent StoreSide storefronts.
          </p>
        </div>

        {/* Inline Catalog Search */}
        <form
          role="search"
          onSubmit={handleSearchSubmit}
          className="flex w-full items-center gap-2 rounded-full border border-linen bg-white p-1.5 shadow-xs lg:max-w-md"
        >
          <div className="relative flex flex-1 items-center">
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
              aria-hidden="true"
            />
            <label htmlFor="catalog-search-input" className="sr-only">
              Search products in catalog
            </label>
            <input
              id="catalog-search-input"
              type="search"
              value={searchInput}
              onChange={(event) => {
                const value = event.target.value;
                setDraftQuery(value);
                updateUrlFilters({ query: value });
              }}
              placeholder="Search ceramics, linen, stores..."
              className="h-9 w-full rounded-full bg-transparent pr-8 pl-9 text-sm text-ink placeholder:text-ink-muted focus:outline-none"
            />
            {searchInput ? (
              <button
                type="button"
                onClick={() => {
                  setDraftQuery(null);
                  updateUrlFilters({ query: "" });
                }}
                aria-label="Clear product search"
                className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <Button type="submit" size="sm" className="h-9 px-4">
            Search
          </Button>
        </form>
      </div>

      {/* Main Two-Column Layout */}
      <div className="mt-8 grid gap-8 lg:grid-cols-12">
        {/* Desktop Sidebar Filters */}
        <aside
          aria-label="Product catalog filters"
          className="hidden lg:col-span-3 lg:block"
        >
          <div className="sticky top-24 rounded-2xl border border-linen bg-white p-5">
            <FilterPanel
              filters={filtersFromUrl}
              categories={categories}
              stores={stores}
              hasActiveFilters={hasAnyModification}
              onCategoryChange={(category) => updateUrlFilters({ category })}
              onStoreChange={(storeSlug) => updateUrlFilters({ storeSlug })}
              onPriceRangeChange={(priceRange) =>
                updateUrlFilters({ priceRange })
              }
              onInStockChange={(inStockOnly) =>
                updateUrlFilters({ inStockOnly })
              }
              onClearAll={handleClearAll}
            />
          </div>
        </aside>

        {/* Results Column */}
        <div className="lg:col-span-9">
          {/* Toolbar: Mobile Filter Trigger + Product Count + Sort */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-linen bg-surface/65 px-4 py-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(true)}
                aria-expanded={mobileFiltersOpen}
                aria-controls="mobile-filter-drawer"
                className="inline-flex h-9 items-center gap-2 rounded-full border border-linen bg-white px-4 text-xs font-semibold text-ink transition-colors hover:bg-surface lg:hidden cursor-pointer"
              >
                <SlidersHorizontal
                  className="h-3.5 w-3.5 text-pine"
                  aria-hidden="true"
                />
                Filters
                {activeFilterCount > 0 ? (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-pine px-1.5 font-mono text-[11px] text-white">
                    {activeFilterCount}
                  </span>
                ) : null}
              </button>

              <p
                aria-live="polite"
                className="text-sm font-medium text-ink-secondary"
              >
                {loading ? (
                  "Loading catalog..."
                ) : (
                  <>
                    Showing{" "}
                    <span className="font-mono font-semibold text-ink">
                      {products.length}
                    </span>{" "}
                    of{" "}
                    <span className="font-mono font-semibold text-ink">
                      {meta.total}
                    </span>{" "}
                    {meta.total === 1 ? "product" : "products"}
                  </>
                )}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <ArrowUpDown
                className="h-3.5 w-3.5 text-ink-muted"
                aria-hidden="true"
              />
              <label
                htmlFor="catalog-sort-select"
                className="text-xs font-medium text-ink-muted"
              >
                Sort by:
              </label>
              <select
                id="catalog-sort-select"
                value={filtersFromUrl.sortBy}
                onChange={(event) =>
                  updateUrlFilters({
                    sortBy: event.target.value as ProductSortOption,
                  })
                }
                className="h-9 rounded-full border border-linen bg-white px-3.5 text-xs font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-pine cursor-pointer"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Active Filter Chips */}
          {activeFilterCount > 0 ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {filtersFromUrl.query.trim() ? (
                <button
                  type="button"
                  onClick={() => {
                    setDraftQuery(null);
                    updateUrlFilters({ query: "" });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#cfe0d4] bg-surface-sage px-3 py-1 text-xs font-medium text-pine hover:bg-[#dce8df] cursor-pointer"
                >
                  Search: &ldquo;{filtersFromUrl.query.trim()}&rdquo;
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}

              {filtersFromUrl.category !== "all" ? (
                <button
                  type="button"
                  onClick={() => updateUrlFilters({ category: "all" })}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#cfe0d4] bg-surface-sage px-3 py-1 text-xs font-medium text-pine hover:bg-[#dce8df] cursor-pointer"
                >
                  {activeCategoryLabel}
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}

              {filtersFromUrl.storeSlug ? (
                <button
                  type="button"
                  onClick={() => updateUrlFilters({ storeSlug: "" })}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#cfe0d4] bg-surface-sage px-3 py-1 text-xs font-medium text-pine hover:bg-[#dce8df] cursor-pointer"
                >
                  Store: {activeStoreLabel}
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}

              {filtersFromUrl.priceRange !== "all" ? (
                <button
                  type="button"
                  onClick={() => updateUrlFilters({ priceRange: "all" })}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#cfe0d4] bg-surface-sage px-3 py-1 text-xs font-medium text-pine hover:bg-[#dce8df] cursor-pointer"
                >
                  {activePriceLabel}
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}

              {filtersFromUrl.inStockOnly ? (
                <button
                  type="button"
                  onClick={() => updateUrlFilters({ inStockOnly: false })}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#cfe0d4] bg-surface-sage px-3 py-1 text-xs font-medium text-pine hover:bg-[#dce8df] cursor-pointer"
                >
                  In stock only
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}

              <button
                type="button"
                onClick={handleClearAll}
                className="text-xs font-semibold text-ink-secondary underline underline-offset-4 hover:text-pine cursor-pointer"
              >
                Clear all
              </button>
            </div>
          ) : null}

          {/* Loading, Error, Empty, or Product Grid */}
          {loading ? (
            <div
              role="status"
              aria-label="Loading products"
              className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3"
            >
              {[1, 2, 3, 4, 5, 6].map((slot) => (
                <div
                  key={slot}
                  className="overflow-hidden rounded-2xl border border-linen bg-white p-4"
                >
                  <div className="aspect-square animate-pulse rounded-xl bg-surface-muted" />
                  <div className="mt-4 h-4 w-1/3 animate-pulse rounded bg-surface-muted" />
                  <div className="mt-2 h-5 w-3/4 animate-pulse rounded bg-surface-muted" />
                  <div className="mt-5 h-9 w-full animate-pulse rounded-full bg-surface-muted" />
                </div>
              ))}
            </div>
          ) : errorMessage ? (
            <div
              role="alert"
              className="mt-6 flex flex-col items-center justify-center rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-6 py-12 text-center"
            >
              <AlertCircle
                className="h-8 w-8 text-[#9a4633]"
                aria-hidden="true"
              />
              <h2 className="mt-3 font-display text-xl font-semibold text-ink">
                Unable to load catalog items
              </h2>
              <p className="mt-1.5 max-w-md text-sm text-ink-secondary">
                {errorMessage}
              </p>
              <Button
                variant="primary"
                size="sm"
                className="mt-5"
                onClick={() => setReloadKey((k) => k + 1)}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry Catalog
              </Button>
            </div>
          ) : products.length === 0 ? (
            <div
              role="status"
              className="mt-6 flex flex-col items-center justify-center rounded-2xl border border-dashed border-linen bg-surface/65 px-6 py-16 text-center"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-sage text-pine">
                <PackageSearch className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="mt-4 font-display text-xl font-semibold text-ink">
                {activeFilterCount > 0
                  ? "No goods matched your current filters"
                  : "No published products in the marketplace yet"}
              </h2>
              <p className="mt-1.5 max-w-md text-sm text-ink-secondary">
                {activeFilterCount > 0
                  ? "Try widening your price range, clearing your search keywords, or browsing all categories."
                  : "Once independent StoreSide merchants create and publish products, they will appear here."}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                {activeFilterCount > 0 ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleClearAll}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear All Filters
                  </Button>
                ) : (
                  <Link
                    href="/account#stores"
                    className="inline-flex h-10 items-center justify-center rounded-full bg-pine px-5 text-xs font-semibold text-white transition-colors hover:bg-pine-hover"
                  >
                    Launch a Storefront
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
                {products.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    isWishlisted={wishlistIds.includes(product.id)}
                    onToggleWishlist={toggleWishlist}
                    onAddToBag={(item) => addToBag(item, 1)}
                  />
                ))}
              </div>

              {meta.totalPages > 1 ? (
                <nav
                  aria-label="Catalog pagination"
                  className="mt-8 flex items-center justify-between border-t border-linen pt-6"
                >
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={meta.page <= 1}
                    onClick={() => updateUrlFilters({ page: meta.page - 1 })}
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    Previous
                  </Button>
                  <span className="font-mono text-xs font-medium text-ink-secondary">
                    Page {meta.page} of {meta.totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={meta.page >= meta.totalPages}
                    onClick={() => updateUrlFilters({ page: meta.page + 1 })}
                  >
                    Next
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </nav>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      {mobileFiltersOpen ? (
        <div
          id="mobile-filter-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Filter catalog"
          className="fixed inset-0 z-50 flex lg:hidden"
        >
          <div
            onClick={() => setMobileFiltersOpen(false)}
            className="fixed inset-0 bg-[#1a241e]/35 backdrop-blur-xs"
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full w-full max-w-xs flex-col bg-white p-5 shadow-2xl">
            <div className="mb-3 flex shrink-0 items-center justify-between border-b border-linen pb-3">
              <span className="font-display text-lg font-semibold text-ink">
                Filter Catalog
              </span>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                aria-label="Close filters drawer"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-linen text-ink-secondary hover:bg-surface cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <FilterPanel
                filters={filtersFromUrl}
                categories={categories}
                stores={stores}
                hasActiveFilters={hasAnyModification}
                showTitle={false}
                onCategoryChange={(category: CategorySlug) =>
                  updateUrlFilters({ category })
                }
                onStoreChange={(storeSlug) => updateUrlFilters({ storeSlug })}
                onPriceRangeChange={(priceRange: PriceRangeId) =>
                  updateUrlFilters({ priceRange })
                }
                onInStockChange={(inStockOnly) =>
                  updateUrlFilters({ inStockOnly })
                }
                onClearAll={handleClearAll}
              />
            </div>

            <div className="mt-4 shrink-0 border-t border-linen pt-4">
              <Button
                variant="primary"
                className="w-full"
                onClick={() => setMobileFiltersOpen(false)}
              >
                Show {meta.total}{" "}
                {meta.total === 1 ? "Product" : "Products"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
