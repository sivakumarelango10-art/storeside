"use client";

import { RotateCcw } from "lucide-react";
import { INR_PRICE_RANGE_BOUNDS } from "@/lib/catalog";
import type { PublicCategorySummary, PublicStoreSummary } from "@/types/api";
import type {
  CategorySlug,
  PriceRangeId,
  ProductFilterState,
} from "@/types/catalog";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface FilterPanelProps {
  filters: ProductFilterState & { storeSlug: string };
  categories: readonly PublicCategorySummary[];
  stores: readonly PublicStoreSummary[];
  hasActiveFilters: boolean;
  showTitle?: boolean;
  onCategoryChange: (category: CategorySlug) => void;
  onStoreChange: (storeSlug: string) => void;
  onPriceRangeChange: (priceRange: PriceRangeId) => void;
  onInStockChange: (inStockOnly: boolean) => void;
  onClearAll: () => void;
}

const PRICE_OPTIONS: readonly PriceRangeId[] = [
  "all",
  "under-50",
  "50-85",
  "over-85",
];

/** Shared filter controls backed by live storefront categories and stores. */
export function FilterPanel({
  filters,
  categories,
  stores,
  hasActiveFilters,
  showTitle = true,
  onCategoryChange,
  onStoreChange,
  onPriceRangeChange,
  onInStockChange,
  onClearAll,
}: FilterPanelProps) {
  return (
    <div className="space-y-6">
      {showTitle || hasActiveFilters ? (
        <div className="flex items-center justify-between">
          {showTitle ? (
            <h2 className="font-display text-lg font-semibold text-ink">
              Filter Catalog
            </h2>
          ) : (
            <span className="text-xs font-medium text-ink-muted">
              Active refinements
            </span>
          )}
          {hasActiveFilters ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={onClearAll}
              className="h-8 px-2.5 text-xs text-pine hover:text-pine-hover"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Clear all
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Categories */}
      <fieldset
        className={cn(
          showTitle || hasActiveFilters ? "border-t border-linen pt-5" : "pt-1"
        )}
      >
        <legend className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
          Category
        </legend>
        <div className="mt-3 space-y-1.5">
          <button
            type="button"
            onClick={() => onCategoryChange("all")}
            aria-pressed={filters.category === "all"}
            className={cn(
              "flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer",
              filters.category === "all"
                ? "bg-surface-sage font-semibold text-pine"
                : "text-ink-secondary hover:bg-surface hover:text-ink"
            )}
          >
            <span>All Categories</span>
          </button>

          {categories.map((cat) => {
            const active = filters.category === cat.slug;
            return (
              <button
                key={cat.slug}
                type="button"
                onClick={() => onCategoryChange(cat.slug)}
                aria-pressed={active}
                className={cn(
                  "flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer",
                  active
                    ? "bg-surface-sage font-semibold text-pine"
                    : "text-ink-secondary hover:bg-surface hover:text-ink"
                )}
              >
                <span className="truncate">{cat.name}</span>
                <span className="font-mono text-xs text-ink-muted">
                  {cat.productCount}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Stores */}
      {stores.length > 0 ? (
        <fieldset className="border-t border-linen pt-5">
          <legend className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
            Independent Store
          </legend>
          <div className="mt-3 space-y-1.5">
            <button
              type="button"
              onClick={() => onStoreChange("")}
              aria-pressed={!filters.storeSlug}
              className={cn(
                "flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer",
                !filters.storeSlug
                  ? "bg-surface-sage font-semibold text-pine"
                  : "text-ink-secondary hover:bg-surface hover:text-ink"
              )}
            >
              <span>All Stores</span>
            </button>
            {stores.map((store) => {
              const active = filters.storeSlug === store.slug;
              return (
                <button
                  key={store.id}
                  type="button"
                  onClick={() => onStoreChange(store.slug)}
                  aria-pressed={active}
                  className={cn(
                    "flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer",
                    active
                      ? "bg-surface-sage font-semibold text-pine"
                      : "text-ink-secondary hover:bg-surface hover:text-ink"
                  )}
                >
                  <span className="truncate">{store.name}</span>
                  <span className="font-mono text-xs text-ink-muted">
                    {store.productCount}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      {/* Price Range */}
      <fieldset className="border-t border-linen pt-5">
        <legend className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
          Price Range
        </legend>
        <div className="mt-3 space-y-2">
          {PRICE_OPTIONS.map((optionId) => (
            <label
              key={optionId}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm text-ink-secondary transition-colors hover:bg-surface hover:text-ink"
            >
              <input
                type="radio"
                name="catalog-price-range"
                value={optionId}
                checked={filters.priceRange === optionId}
                onChange={() => onPriceRangeChange(optionId)}
                className="h-4 w-4 accent-pine"
              />
              <span
                className={cn(
                  filters.priceRange === optionId && "font-semibold text-ink"
                )}
              >
                {INR_PRICE_RANGE_BOUNDS[optionId].label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* Availability */}
      <fieldset className="border-t border-linen pt-5">
        <legend className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
          Availability
        </legend>
        <label className="mt-3 flex cursor-pointer items-center gap-2.5 rounded-xl border border-linen bg-surface/60 px-3.5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-surface">
          <input
            type="checkbox"
            checked={filters.inStockOnly}
            onChange={(event) => onInStockChange(event.target.checked)}
            className="h-4 w-4 rounded accent-pine"
          />
          <span>In stock &amp; ready to ship</span>
        </label>
      </fieldset>
    </div>
  );
}
