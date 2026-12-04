"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, PackageSearch, RotateCcw } from "lucide-react";
import { getApiErrorMessage } from "@/lib/api-client";
import {
  listStorefrontCategories,
  listStorefrontProducts,
} from "@/lib/api/catalog";
import {
  flattenCategoriesBySlug,
  mapStorefrontSummaryToProduct,
} from "@/lib/catalog-mapper";
import { cn } from "@/lib/utils";
import type { PublicCategorySummary } from "@/types/api";
import type { CategorySlug, Product } from "@/types/catalog";
import { useStorefront } from "@/components/providers/storefront-provider";
import { SectionHeading } from "@/components/home/section-heading";
import { ProductCard } from "@/components/home/product-card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

/** Interactive featured products showcase backed by GET /api/v1/storefront/products. */
export function FeaturedProducts() {
  const {
    selectedCategory,
    setSelectedCategory,
    searchQuery,
    setSearchQuery,
    wishlistIds,
    toggleWishlist,
    addToBag,
  } = useStorefront();

  const [products, setProducts] = React.useState<Product[]>([]);
  const [categories, setCategories] = React.useState<PublicCategorySummary[]>(
    []
  );
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    void listStorefrontCategories({}, controller.signal)
      .then((tree) => {
        const flat = flattenCategoriesBySlug(tree);
        const deduped = new Map<string, PublicCategorySummary>();
        for (const cat of flat) {
          if (!deduped.has(cat.slug)) {
            deduped.set(cat.slug, cat);
          }
        }
        setCategories(Array.from(deduped.values()));
      })
      .catch(() => {
        // Categories are optional for featured product rendering.
      });
    return () => controller.abort();
  }, []);

  React.useEffect(() => {
    let active = true;
    const controller = new AbortController();

    void Promise.resolve()
      .then(async () => {
        if (!active) return;
        setLoading(true);
        setErrorMessage(null);
        const { items } = await listStorefrontProducts(
          {
            page: 1,
            limit: 6,
            sort: "newest",
            categorySlug:
              selectedCategory !== "all" ? selectedCategory : undefined,
            q: searchQuery.trim() || undefined,
          },
          controller.signal
        );
        if (!active) return;
        setProducts(items.map(mapStorefrontSummaryToProduct));
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getApiErrorMessage(error));
          setProducts([]);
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
  }, [selectedCategory, searchQuery, reloadKey]);

  const handleCategoryChange = (category: CategorySlug) => {
    setSelectedCategory(category);
  };

  const resetAllFilters = () => {
    setSelectedCategory("all");
    setSearchQuery("");
  };

  return (
    <section
      id="featured-products"
      aria-labelledby="featured-products-heading"
      className="bg-surface/65 py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <SectionHeading
            headingId="featured-products-heading"
            eyebrow="Featured Goods"
            title="Curated pieces ready to ship plastic-free"
            description="Browse published goods directly from active independent StoreSide merchants."
          />

          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="eco">Live Marketplace Catalog</Badge>
            <Link
              href="/products"
              className="inline-flex items-center gap-1 text-sm font-semibold text-pine underline decoration-pine/30 underline-offset-4 transition-colors hover:text-pine-hover"
            >
              Browse full catalog
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            {searchQuery.trim() ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSearchQuery("")}
              >
                Clear search: &ldquo;{searchQuery.trim()}&rdquo;
              </Button>
            ) : null}
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div
          role="tablist"
          aria-label="Filter featured products by category"
          className="mt-8 flex flex-wrap items-center gap-2"
        >
          <button
            role="tab"
            type="button"
            aria-selected={selectedCategory === "all"}
            onClick={() => handleCategoryChange("all")}
            className={cn(
              "rounded-full border px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer",
              selectedCategory === "all"
                ? "border-pine bg-pine text-white"
                : "border-linen bg-white text-ink-secondary hover:border-[#cfc7b8] hover:text-ink"
            )}
          >
            All Categories
          </button>
          {categories.slice(0, 6).map((cat) => {
            const active = selectedCategory === cat.slug;
            return (
              <button
                key={cat.slug}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => handleCategoryChange(cat.slug)}
                className={cn(
                  "rounded-full border px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer",
                  active
                    ? "border-pine bg-pine text-white"
                    : "border-linen bg-white text-ink-secondary hover:border-[#cfc7b8] hover:text-ink"
                )}
              >
                {cat.name}
              </button>
            );
          })}
        </div>

        {/* Loading, Error, Empty, or Product Grid */}
        {loading ? (
          <div
            role="status"
            aria-label="Loading featured products"
            className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
          >
            {[1, 2, 3].map((slot) => (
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
            className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-6 py-12 text-center"
          >
            <AlertCircle
              className="h-8 w-8 text-[#9a4633]"
              aria-hidden="true"
            />
            <h3 className="mt-3 font-display text-xl font-semibold text-ink">
              Unable to load featured products
            </h3>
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
            className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-dashed border-linen bg-white px-6 py-14 text-center"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-sage text-pine">
              <PackageSearch className="h-6 w-6" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-xl font-semibold text-ink">
              {searchQuery.trim() || selectedCategory !== "all"
                ? "No published goods matched your filter"
                : "No published products yet"}
            </h3>
            <p className="mt-1.5 max-w-md text-sm text-ink-secondary">
              {searchQuery.trim() || selectedCategory !== "all"
                ? "Try clearing your search or switching back to all categories."
                : "Create your first StoreSide storefront and publish a product from the Seller Studio."}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              {searchQuery.trim() || selectedCategory !== "all" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={resetAllFilters}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Show All Categories
                </Button>
              ) : (
                <Link
                  href="/account#stores"
                  className="inline-flex h-10 items-center justify-center rounded-full bg-pine px-5 text-xs font-semibold text-white transition-colors hover:bg-pine-hover"
                >
                  Open a Storefront
                </Link>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                isWishlisted={wishlistIds.includes(product.id)}
                onToggleWishlist={toggleWishlist}
                onAddToBag={addToBag}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
