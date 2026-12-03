"use client";

import * as React from "react";
import { AlertCircle, PackageSearch, RotateCcw } from "lucide-react";
import {
  FEATURED_PRODUCTS,
  SEARCH_SCOPES,
  type CategorySlug,
} from "@/data/homepage";
import { cn } from "@/lib/utils";
import { useStorefrontPreview } from "@/components/home/storefront-preview-provider";
import { SectionHeading } from "@/components/home/section-heading";
import { ProductCard } from "@/components/home/product-card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type CatalogViewState = "ready" | "loading" | "error";

/** Interactive featured products showcase with category filters, search integration, and loading/empty/error UI states. */
export function FeaturedProducts() {
  const {
    selectedCategory,
    setSelectedCategory,
    searchQuery,
    setSearchQuery,
    wishlistIds,
    toggleWishlist,
    addToBag,
  } = useStorefrontPreview();

  const [viewState, setViewState] = React.useState<CatalogViewState>("ready");
  const loadingTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  React.useEffect(() => {
    return () => {
      if (loadingTimerRef.current) {
        clearTimeout(loadingTimerRef.current);
      }
    };
  }, []);

  const filteredProducts = React.useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    return FEATURED_PRODUCTS.filter((product) => {
      const matchesCategory =
        selectedCategory === "all" || product.category === selectedCategory;
      if (!matchesCategory) return false;
      if (!normalized) return true;
      return (
        product.name.toLowerCase().includes(normalized) ||
        product.storeName.toLowerCase().includes(normalized) ||
        product.categoryLabel.toLowerCase().includes(normalized) ||
        product.ecoBadge.toLowerCase().includes(normalized) ||
        product.materialNote.toLowerCase().includes(normalized)
      );
    });
  }, [selectedCategory, searchQuery]);

  const handleCategoryChange = (category: CategorySlug) => {
    setSelectedCategory(category);
  };

  const resetAllFilters = () => {
    setSelectedCategory("all");
    setSearchQuery("");
    setViewState("ready");
  };

  const retryCatalogPreview = () => {
    setViewState("loading");
    if (loadingTimerRef.current) {
      clearTimeout(loadingTimerRef.current);
    }
    loadingTimerRef.current = setTimeout(() => {
      setViewState("ready");
    }, 450);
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
            description="Browse static demonstration products crafted by independent StoreSide merchants."
          />

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">Static Preview Catalog</Badge>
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
          {SEARCH_SCOPES.map((scope) => {
            const active = selectedCategory === scope.value;
            return (
              <button
                key={scope.value}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => handleCategoryChange(scope.value)}
                className={cn(
                  "rounded-full border px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer",
                  active
                    ? "border-pine bg-pine text-white"
                    : "border-linen bg-white text-ink-secondary hover:border-[#cfc7b8] hover:text-ink"
                )}
              >
                {scope.value === "all" ? "All Categories" : scope.label}
              </button>
            );
          })}
        </div>

        {/* Loading, Error, Empty, or Product Grid */}
        {viewState === "loading" ? (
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
        ) : viewState === "error" ? (
          <div
            role="alert"
            className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-6 py-12 text-center"
          >
            <AlertCircle
              className="h-8 w-8 text-[#9a4633]"
              aria-hidden="true"
            />
            <h3 className="mt-3 font-display text-xl font-semibold text-ink">
              Unable to display preview catalog
            </h3>
            <p className="mt-1.5 max-w-md text-sm text-ink-secondary">
              Something interrupted the preview view. Reload the static
              demonstration goods below.
            </p>
            <Button
              variant="primary"
              size="sm"
              className="mt-5"
              onClick={retryCatalogPreview}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reload Preview
            </Button>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div
            role="status"
            className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-dashed border-linen bg-white px-6 py-14 text-center"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-sage text-pine">
              <PackageSearch className="h-6 w-6" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-xl font-semibold text-ink">
              No matching goods in this preview
            </h3>
            <p className="mt-1.5 max-w-md text-sm text-ink-secondary">
              Try clearing your search query or switching back to all
              categories to view all curated independent maker pieces.
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-5"
              onClick={resetAllFilters}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Show All Featured Goods
            </Button>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProducts.map((product) => (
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
