"use client";

import * as React from "react";
import Image from "next/image";
import {
  ArrowUpDown,
  CheckCircle2,
  FileText,
  Info,
  Leaf,
  Mail,
  MapPin,
  PackageSearch,
  RotateCcw,
  Search,
  Sparkles,
  Store,
  X,
} from "lucide-react";
import { SORT_OPTIONS } from "@/data/catalog";
import {
  DEFAULT_PRODUCT_FILTERS,
  filterAndSortProducts,
} from "@/lib/catalog";
import type {
  CategorySlug,
  Product,
  ProductFilterState,
  ProductSortOption,
} from "@/types/catalog";
import type { DemoStore } from "@/types/store";
import { cn } from "@/lib/utils";
import { useStorefront } from "@/components/providers/storefront-provider";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProductCard } from "@/components/home/product-card";

type StoreTab = "products" | "about" | "policies";

interface StorefrontClientProps {
  store: DemoStore;
  products: readonly Product[];
}

/** Public independent seller storefront view (/store/[slug]). */
export function StorefrontClient({ store, products }: StorefrontClientProps) {
  const { wishlistIds, toggleWishlist, addToBag } = useStorefront();

  const [activeTab, setActiveTab] = React.useState<StoreTab>("products");
  const [filters, setFilters] = React.useState<ProductFilterState>({
    ...DEFAULT_PRODUCT_FILTERS,
    sortBy: "popular",
  });

  const storeCategories = React.useMemo(() => {
    const map = new Map<Exclude<CategorySlug, "all">, string>();
    for (const product of products) {
      map.set(product.category, product.categoryLabel);
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [products]);

  const filteredProducts = React.useMemo(
    () => filterAndSortProducts(products, filters),
    [products, filters]
  );

  const hasProductFilters =
    filters.query.trim().length > 0 ||
    filters.category !== "all" ||
    filters.sortBy !== "popular";

  const resetProductFilters = () => {
    setFilters({ ...DEFAULT_PRODUCT_FILTERS, sortBy: "popular" });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Independent Stores", href: "/stores" },
          { label: store.name },
        ]}
      />

      {/* Storefront Header Banner */}
      <section
        aria-label={`${store.name} storefront header`}
        className="overflow-hidden rounded-3xl border border-linen bg-white"
      >
        <div className="relative h-48 bg-surface-muted sm:h-64">
          <Image
            src={store.banner}
            alt={store.bannerAlt}
            fill
            priority
            sizes="(max-width: 1280px) 100vw, 1280px"
            className="object-cover"
          />
          <div
            className="absolute inset-0 bg-gradient-to-t from-[#1a241e]/55 via-transparent to-transparent"
            aria-hidden="true"
          />
          <div className="absolute top-4 left-4 flex flex-wrap gap-2">
            <Badge variant="warm" className="bg-[#faf3e8]/95 backdrop-blur-xs">
              Demo Storefront
            </Badge>
            {store.featured ? (
              <Badge variant="solid">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Featured Seller
              </Badge>
            ) : null}
          </div>
        </div>

        <div className="p-6 sm:p-8">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <div className="relative -mt-16 h-24 w-24 shrink-0 overflow-hidden rounded-2xl border-4 border-white bg-surface-muted shadow-md sm:-mt-20 sm:h-28 sm:w-28">
                <Image
                  src={store.logo}
                  alt={store.logoAlt}
                  fill
                  sizes="112px"
                  className="object-cover"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                  <span className="font-mono">{store.handle}</span>
                  <span>·</span>
                  <span>{store.foundedYear}</span>
                  <span>·</span>
                  <span className="font-semibold text-pine">
                    {store.categoryLabel}
                  </span>
                </div>

                <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
                  {store.name}
                </h1>

                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-secondary sm:text-base">
                  {store.description}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2 rounded-2xl border border-linen bg-surface/75 p-4 text-xs text-ink-secondary lg:min-w-72">
              <p className="flex items-center gap-2 font-medium text-ink">
                <MapPin className="h-4 w-4 text-pine" aria-hidden="true" />
                {store.location}
              </p>
              <p className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-pine" aria-hidden="true" />
                <span className="font-mono">{store.contactEmail}</span>
              </p>
              <p className="flex items-center gap-2 font-semibold text-pine">
                <Leaf className="h-4 w-4" aria-hidden="true" />
                {store.ecoPledge}
              </p>
            </div>
          </div>

          {/* Storefront Navigation Tabs */}
          <div
            role="tablist"
            aria-label="Storefront sections"
            className="mt-8 flex flex-wrap gap-2 border-t border-linen pt-5"
          >
            <button
              role="tab"
              type="button"
              aria-selected={activeTab === "products"}
              onClick={() => setActiveTab("products")}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-full border px-5 text-xs font-semibold transition-colors cursor-pointer",
                activeTab === "products"
                  ? "border-pine bg-pine text-white"
                  : "border-linen bg-surface text-ink-secondary hover:text-ink"
              )}
            >
              <Store className="h-3.5 w-3.5" aria-hidden="true" />
              Products ({products.length})
            </button>

            <button
              role="tab"
              type="button"
              aria-selected={activeTab === "about"}
              onClick={() => setActiveTab("about")}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-full border px-5 text-xs font-semibold transition-colors cursor-pointer",
                activeTab === "about"
                  ? "border-pine bg-pine text-white"
                  : "border-linen bg-surface text-ink-secondary hover:text-ink"
              )}
            >
              <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
              About
            </button>

            <button
              role="tab"
              type="button"
              aria-selected={activeTab === "policies"}
              onClick={() => setActiveTab("policies")}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-full border px-5 text-xs font-semibold transition-colors cursor-pointer",
                activeTab === "policies"
                  ? "border-pine bg-pine text-white"
                  : "border-linen bg-surface text-ink-secondary hover:text-ink"
              )}
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              Policies
            </button>
          </div>
        </div>
      </section>

      {/* Tab Content */}
      <div className="mt-8">
        {activeTab === "products" ? (
          <section aria-label={`${store.name} product catalog`}>
            {/* Store-Scoped Search, Category Filter & Sort */}
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-linen bg-surface/65 p-4 lg:flex-row lg:items-center">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex w-full items-center sm:w-64">
                  <Search
                    className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
                    aria-hidden="true"
                  />
                  <label htmlFor="store-product-search" className="sr-only">
                    Search products in {store.name}
                  </label>
                  <input
                    id="store-product-search"
                    type="search"
                    value={filters.query}
                    onChange={(event) =>
                      setFilters((prev) => ({
                        ...prev,
                        query: event.target.value,
                      }))
                    }
                    placeholder={`Search in ${store.name}...`}
                    className="h-9 w-full rounded-full border border-linen bg-white pr-8 pl-9 text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-pine"
                  />
                  {filters.query ? (
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((prev) => ({ ...prev, query: "" }))
                      }
                      aria-label="Clear store product search"
                      className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-muted hover:text-ink cursor-pointer"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {storeCategories.length > 1 ? (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((prev) => ({ ...prev, category: "all" }))
                      }
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-xs font-semibold cursor-pointer",
                        filters.category === "all"
                          ? "border-pine bg-pine text-white"
                          : "border-linen bg-white text-ink-secondary"
                      )}
                    >
                      All ({products.length})
                    </button>
                    {storeCategories.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() =>
                          setFilters((prev) => ({ ...prev, category: cat.id }))
                        }
                        className={cn(
                          "rounded-full border px-3 py-1.5 text-xs font-semibold cursor-pointer",
                          filters.category === cat.id
                            ? "border-pine bg-pine text-white"
                            : "border-linen bg-white text-ink-secondary"
                        )}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-3 lg:justify-end">
                <span className="text-xs font-medium text-ink-secondary">
                  {filteredProducts.length}{" "}
                  {filteredProducts.length === 1 ? "product" : "products"}
                </span>
                <div className="flex items-center gap-2">
                  <ArrowUpDown
                    className="h-3.5 w-3.5 text-ink-muted"
                    aria-hidden="true"
                  />
                  <label
                    htmlFor="store-product-sort"
                    className="text-xs text-ink-muted"
                  >
                    Sort:
                  </label>
                  <select
                    id="store-product-sort"
                    value={filters.sortBy}
                    onChange={(event) =>
                      setFilters((prev) => ({
                        ...prev,
                        sortBy: event.target.value as ProductSortOption,
                      }))
                    }
                    className="h-9 rounded-full border border-linen bg-white px-3 text-xs font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-pine cursor-pointer"
                  >
                    {SORT_OPTIONS.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {filteredProducts.length === 0 ? (
              <div
                role="status"
                className="mt-6 flex flex-col items-center justify-center rounded-3xl border border-dashed border-linen bg-surface/65 px-6 py-14 text-center"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-sage text-pine">
                  <PackageSearch className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="mt-4 font-display text-xl font-semibold text-ink">
                  No matching items in {store.name}
                </h2>
                <p className="mt-1.5 max-w-md text-sm text-ink-secondary">
                  Reset your search or category filter to view all pieces from
                  this studio.
                </p>
                {hasProductFilters ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-5"
                    onClick={resetProductFilters}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reset Store Filters
                  </Button>
                ) : null}
              </div>
            ) : (
              <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {filteredProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    isWishlisted={wishlistIds.includes(product.id)}
                    onToggleWishlist={toggleWishlist}
                    onAddToBag={(item) => addToBag(item, 1)}
                  />
                ))}
              </div>
            )}
          </section>
        ) : activeTab === "about" ? (
          <section
            aria-label={`About ${store.name}`}
            className="grid gap-6 lg:grid-cols-12"
          >
            <div className="rounded-3xl border border-linen bg-white p-6 sm:p-8 lg:col-span-7">
              <p className="text-xs font-semibold tracking-[0.14em] text-pine uppercase">
                Studio Story · Demo Profile
              </p>
              <h2 className="mt-2 font-display text-2xl font-semibold text-ink sm:text-3xl">
                About {store.name}
              </h2>
              <p className="mt-4 text-base font-medium leading-relaxed text-ink">
                {store.about.intro}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-ink-secondary sm:text-base">
                {store.about.story}
              </p>

              <div className="mt-6 border-t border-linen pt-5">
                <h3 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
                  Store Highlights
                </h3>
                <ul className="mt-3 space-y-2.5">
                  {store.about.highlights.map((highlight) => (
                    <li
                      key={highlight}
                      className="flex items-start gap-2.5 text-sm text-ink-secondary"
                    >
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-pine"
                        aria-hidden="true"
                      />
                      <span>{highlight}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <aside className="rounded-3xl border border-[#cfe0d4] bg-surface-sage p-6 sm:p-8 lg:col-span-5">
              <Badge variant="eco" className="bg-white">
                <Leaf className="h-3 w-3" aria-hidden="true" />
                Sustainability Commitments
              </Badge>
              <h3 className="mt-4 font-display text-2xl font-semibold text-ink">
                {store.ecoPledge}
              </h3>
              <ul className="mt-5 space-y-3">
                {store.sustainabilityHighlights.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2.5 rounded-2xl border border-[#cfe0d4] bg-white/90 p-3.5 text-sm text-ink-secondary"
                  >
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-pine"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </aside>
          </section>
        ) : (
          <section
            aria-label={`${store.name} demo policies`}
            className="space-y-5"
          >
            <div className="flex items-start gap-2.5 rounded-2xl border border-[#ebd9c1] bg-[#faf3e8]/80 p-4 text-xs leading-relaxed text-[#6b4219]">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                <strong>Illustrative Demo Policies:</strong> The shipping,
                return, and cancellation policies below are demonstration
                placeholders for Phase 5 UI preview and do not represent actual
                binding seller commitments.
              </p>
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              <article className="rounded-3xl border border-linen bg-white p-6">
                <Badge variant="neutral" className="mb-3">
                  Shipping (Demo)
                </Badge>
                <h2 className="font-display text-xl font-semibold text-ink">
                  Shipping Policy
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-ink-secondary">
                  {store.policies.shipping}
                </p>
              </article>

              <article className="rounded-3xl border border-linen bg-white p-6">
                <Badge variant="neutral" className="mb-3">
                  Returns (Demo)
                </Badge>
                <h2 className="font-display text-xl font-semibold text-ink">
                  Return Policy
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-ink-secondary">
                  {store.policies.returns}
                </p>
              </article>

              <article className="rounded-3xl border border-linen bg-white p-6">
                <Badge variant="neutral" className="mb-3">
                  Cancellations (Demo)
                </Badge>
                <h2 className="font-display text-xl font-semibold text-ink">
                  Cancellation Policy
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-ink-secondary">
                  {store.policies.cancellation}
                </p>
              </article>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
