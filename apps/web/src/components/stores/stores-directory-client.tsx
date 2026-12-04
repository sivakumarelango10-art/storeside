"use client";

import * as React from "react";
import { ArrowUpDown, RotateCcw, Search, Store, X } from "lucide-react";
import { SEARCH_SCOPES } from "@/data/homepage";
import { DEMO_STORES, STORE_SORT_OPTIONS } from "@/data/stores";
import { DEFAULT_STORE_FILTERS, filterAndSortStores } from "@/lib/stores";
import type { CategorySlug } from "@/types/catalog";
import type { StoreFilterState, StoreSortOption } from "@/types/store";
import { cn } from "@/lib/utils";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StoreCard } from "@/components/stores/store-card";

/** Interactive public seller directory at /stores with search, category filter, and sorting. */
export function StoresDirectoryClient() {
  const [filters, setFilters] = React.useState<StoreFilterState>(
    DEFAULT_STORE_FILTERS
  );

  const filteredStores = React.useMemo(
    () => filterAndSortStores(DEMO_STORES, filters),
    [filters]
  );

  const hasActiveFilters =
    filters.query.trim().length > 0 ||
    filters.category !== "all" ||
    filters.sortBy !== "featured";

  const clearAll = () => {
    setFilters(DEFAULT_STORE_FILTERS);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Independent Stores" },
        ]}
      />

      {/* Page Header */}
      <div className="flex flex-col justify-between gap-6 border-b border-linen pb-7 lg:flex-row lg:items-end">
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Badge variant="eco">
              <Store className="h-3 w-3" aria-hidden="true" />
              Multi-Tenant Storefronts
            </Badge>
            <Badge variant="warm">Demo Seller Directory</Badge>
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            Discover independent makers &amp; stores
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-secondary sm:text-base">
            Browse independent StoreSide storefronts crafting ceramics, organic
            textiles, botanical care, carry goods, and workspace objects.
          </p>
        </div>

        {/* Store Search */}
        <form
          role="search"
          onSubmit={(event) => event.preventDefault()}
          className="flex w-full items-center gap-2 rounded-full border border-linen bg-white p-1.5 shadow-xs lg:max-w-md"
        >
          <div className="relative flex flex-1 items-center">
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
              aria-hidden="true"
            />
            <label htmlFor="stores-search-input" className="sr-only">
              Search independent stores by name, craft, or city
            </label>
            <input
              id="stores-search-input"
              type="search"
              value={filters.query}
              onChange={(event) =>
                setFilters((prev) => ({ ...prev, query: event.target.value }))
              }
              placeholder="Search stores, cities, or materials..."
              className="h-9 w-full rounded-full bg-transparent pr-8 pl-9 text-sm text-ink placeholder:text-ink-muted focus:outline-none"
            />
            {filters.query ? (
              <button
                type="button"
                onClick={() =>
                  setFilters((prev) => ({ ...prev, query: "" }))
                }
                aria-label="Clear store search"
                className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </form>
      </div>

      {/* Category Filter Pills + Sort Toolbar */}
      <div className="mt-6 flex flex-col justify-between gap-4 rounded-2xl border border-linen bg-surface/65 p-4 lg:flex-row lg:items-center">
        <div
          role="tablist"
          aria-label="Filter stores by category"
          className="flex flex-wrap items-center gap-2"
        >
          {SEARCH_SCOPES.map((scope) => {
            const active = filters.category === scope.value;
            return (
              <button
                key={scope.value}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() =>
                  setFilters((prev) => ({
                    ...prev,
                    category: scope.value as CategorySlug,
                  }))
                }
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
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

        <div className="flex flex-wrap items-center justify-between gap-3 lg:justify-end">
          <span className="text-xs font-medium text-ink-secondary">
            Showing{" "}
            <span className="font-mono font-semibold text-ink">
              {filteredStores.length}
            </span>{" "}
            of{" "}
            <span className="font-mono font-semibold text-ink">
              {DEMO_STORES.length}
            </span>{" "}
            {filteredStores.length === 1 ? "store" : "stores"}
          </span>

          <div className="flex items-center gap-2">
            <ArrowUpDown
              className="h-3.5 w-3.5 text-ink-muted"
              aria-hidden="true"
            />
            <label htmlFor="stores-sort-select" className="text-xs text-ink-muted">
              Sort:
            </label>
            <select
              id="stores-sort-select"
              value={filters.sortBy}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  sortBy: event.target.value as StoreSortOption,
                }))
              }
              className="h-9 rounded-full border border-linen bg-white px-3.5 text-xs font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-pine cursor-pointer"
            >
              {STORE_SORT_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Store Grid or Empty State */}
      {filteredStores.length === 0 ? (
        <div
          role="status"
          className="mt-8 flex flex-col items-center justify-center rounded-3xl border border-dashed border-linen bg-surface/65 px-6 py-16 text-center"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-sage text-pine">
            <Store className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-ink">
            No matching independent stores
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-ink-secondary">
            Try clearing your search or switching back to all categories to
            discover every StoreSide studio.
          </p>
          {hasActiveFilters ? (
            <Button
              variant="secondary"
              size="sm"
              className="mt-5"
              onClick={clearAll}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Store Filters
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filteredStores.map((store) => (
            <StoreCard key={store.id} store={store} />
          ))}
        </div>
      )}
    </div>
  );
}
