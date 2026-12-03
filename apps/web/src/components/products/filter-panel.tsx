"use client";

import { RotateCcw } from "lucide-react";
import { PRICE_RANGE_OPTIONS } from "@/data/catalog";
import { SEARCH_SCOPES } from "@/data/homepage";
import type {
  CategorySlug,
  PriceRangeId,
  ProductFilterState,
} from "@/types/catalog";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface FilterPanelProps {
  filters: ProductFilterState;
  categoryCounts: Record<CategorySlug, number>;
  hasActiveFilters: boolean;
  showTitle?: boolean;
  onCategoryChange: (category: CategorySlug) => void;
  onPriceRangeChange: (priceRange: PriceRangeId) => void;
  onInStockChange: (inStockOnly: boolean) => void;
  onClearAll: () => void;
}

/** Shared filter controls used in both the desktop sidebar and mobile filter drawer. */
export function FilterPanel({
  filters,
  categoryCounts,
  hasActiveFilters,
  showTitle = true,
  onCategoryChange,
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
      <fieldset className={cn(showTitle || hasActiveFilters ? "border-t border-linen pt-5" : "pt-1")}>
        <legend className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
          Category
        </legend>
        <div className="mt-3 space-y-1.5">
          {SEARCH_SCOPES.map((scope) => {
            const active = filters.category === scope.value;
            const count = categoryCounts[scope.value] ?? 0;
            return (
              <button
                key={scope.value}
                type="button"
                onClick={() => onCategoryChange(scope.value)}
                aria-pressed={active}
                className={cn(
                  "flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer",
                  active
                    ? "bg-surface-sage font-semibold text-pine"
                    : "text-ink-secondary hover:bg-surface hover:text-ink"
                )}
              >
                <span>{scope.value === "all" ? "All Categories" : scope.label}</span>
                <span className="font-mono text-xs text-ink-muted">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Price Range */}
      <fieldset className="border-t border-linen pt-5">
        <legend className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
          Price Range
        </legend>
        <div className="mt-3 space-y-2">
          {PRICE_RANGE_OPTIONS.map((option) => (
            <label
              key={option.id}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm text-ink-secondary transition-colors hover:bg-surface hover:text-ink"
            >
              <input
                type="radio"
                name="catalog-price-range"
                value={option.id}
                checked={filters.priceRange === option.id}
                onChange={() => onPriceRangeChange(option.id)}
                className="h-4 w-4 accent-pine"
              />
              <span
                className={cn(
                  filters.priceRange === option.id && "font-semibold text-ink"
                )}
              >
                {option.label}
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
