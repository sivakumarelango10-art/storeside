"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import { POPULAR_SEARCH_TERMS } from "@/data/homepage";
import { getApiErrorMessage } from "@/lib/api-client";
import {
  listStorefrontCategories,
  listStorefrontProducts,
} from "@/lib/api/catalog";
import {
  flattenCategoriesBySlug,
  mapStorefrontSummaryToProduct,
} from "@/lib/catalog-mapper";
import { buildProductsUrl } from "@/lib/catalog";
import { formatCurrencyFromCents } from "@/lib/format";
import type { CategorySlug, Product } from "@/types/catalog";
import type { PublicCategorySummary } from "@/types/api";
import { useStorefront } from "@/components/providers/storefront-provider";
import { Button } from "@/components/ui/button";

/** Interactive storefront search bar querying live NestJS storefront APIs. */
export function SearchInterface() {
  const router = useRouter();
  const {
    selectedCategory,
    setSelectedCategory,
    searchQuery,
    setSearchQuery,
  } = useStorefront();

  const [isOpen, setIsOpen] = React.useState(false);
  const [categories, setCategories] = React.useState<PublicCategorySummary[]>(
    []
  );
  const [instantMatches, setInstantMatches] = React.useState<Product[]>([]);
  const [previewTotal, setPreviewTotal] = React.useState(0);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);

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
        // Scope selector still works with "All Stores" if categories are unavailable.
      });
    return () => controller.abort();
  }, []);

  React.useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, []);

  React.useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!isOpen || trimmed.length === 0) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setPreviewLoading(true);
      setPreviewError(null);
      void listStorefrontProducts(
        {
          q: trimmed,
          categorySlug: selectedCategory !== "all" ? selectedCategory : undefined,
          page: 1,
          limit: 6,
        },
        controller.signal
      )
        .then(({ items, meta }) => {
          setInstantMatches(items.map(mapStorefrontSummaryToProduct));
          setPreviewTotal(meta.total);
        })
        .catch((error) => {
          if (error instanceof DOMException && error.name === "AbortError") {
            return;
          }
          setPreviewError(getApiErrorMessage(error));
          setInstantMatches([]);
          setPreviewTotal(0);
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setPreviewLoading(false);
          }
        });
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, searchQuery, selectedCategory]);

  const navigateToCatalog = (term?: string) => {
    const query = typeof term === "string" ? term : searchQuery;
    if (typeof term === "string") {
      setSearchQuery(term);
    }
    setIsOpen(false);
    router.push(
      buildProductsUrl({
        query,
        category: selectedCategory,
      })
    );
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    navigateToCatalog();
  };

  return (
    <section
      id="search-catalog"
      aria-label="Search StoreSide catalog"
      className="border-b border-linen bg-surface/75"
    >
      <div
        ref={containerRef}
        className="relative mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8"
      >
        <form
          role="search"
          onSubmit={handleSubmit}
          className="flex flex-col gap-2.5 rounded-2xl border border-linen bg-white p-2 shadow-xs sm:flex-row sm:items-center"
        >
          <div className="flex items-center gap-2 border-b border-linen px-3 pb-2 sm:border-r sm:border-b-0 sm:pr-3 sm:pb-0">
            <SlidersHorizontal
              className="h-4 w-4 shrink-0 text-pine"
              aria-hidden="true"
            />
            <label htmlFor="storeside-search-scope" className="sr-only">
              Filter search by category
            </label>
            <select
              id="storeside-search-scope"
              value={selectedCategory}
              onChange={(event) =>
                setSelectedCategory(event.target.value as CategorySlug)
              }
              className="w-full bg-transparent py-1.5 text-sm font-medium text-ink focus:outline-none sm:w-44 cursor-pointer"
            >
              <option value="all">All Stores</option>
              {categories.map((cat) => (
                <option key={cat.slug} value={cat.slug}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="relative flex flex-1 items-center">
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
              aria-hidden="true"
            />
            <label htmlFor="storeside-search-input" className="sr-only">
              Search independent stores, materials, or goods
            </label>
            <input
              id="storeside-search-input"
              type="search"
              value={searchQuery}
              onFocus={() => setIsOpen(true)}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setIsOpen(true);
              }}
              placeholder="Search handmade ceramics, linen, botanicals, or independent stores..."
              className="h-10 w-full rounded-xl bg-transparent pr-10 pl-9 text-sm text-ink placeholder:text-ink-muted focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setInstantMatches([]);
                  setPreviewTotal(0);
                }}
                aria-label="Clear search query"
                className="absolute right-2 inline-flex h-7 w-7 items-center justify-center rounded-full text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <Button type="submit" size="sm" className="h-10 px-5 sm:shrink-0">
            Search Goods
          </Button>
        </form>

        {/* Popular discovery chips */}
        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-ink-muted">Popular searches:</span>
          {POPULAR_SEARCH_TERMS.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => navigateToCatalog(term)}
              className="rounded-full border border-linen bg-white px-3 py-1 text-xs font-medium text-ink-secondary transition-colors hover:border-pine hover:text-pine focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer"
            >
              {term}
            </button>
          ))}
        </div>

        {/* Instant Preview Dropdown */}
        {isOpen && searchQuery.trim().length > 0 ? (
          <div
            role="region"
            aria-label="Instant search preview results"
            className="absolute right-4 left-4 z-30 mt-2 rounded-2xl border border-linen bg-white p-4 shadow-xl sm:right-6 sm:left-6 lg:right-8 lg:left-8"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-2">
                {previewLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-pine" aria-hidden="true" />
                    Searching catalog...
                  </>
                ) : (
                  <>
                    Catalog matches ({previewTotal}{" "}
                    {previewTotal === 1 ? "item" : "items"})
                  </>
                )}
              </span>
              <div className="flex items-center gap-4">
                <Link
                  href={buildProductsUrl({
                    query: searchQuery,
                    category: selectedCategory,
                  })}
                  onClick={() => setIsOpen(false)}
                  className="font-semibold text-pine hover:underline"
                >
                  Open full results &rarr;
                </Link>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="font-medium text-ink-secondary hover:text-ink cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            {previewError ? (
              <div className="rounded-xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-4 text-xs font-medium text-[#9a3b29]">
                {previewError}
              </div>
            ) : !previewLoading && instantMatches.length === 0 ? (
              <div className="rounded-xl bg-surface px-4 py-6 text-center">
                <p className="text-sm font-semibold text-ink">
                  No goods matched &ldquo;{searchQuery}&rdquo;
                </p>
                <p className="mt-1 text-xs text-ink-secondary">
                  Try another keyword or browse all published storefront products.
                </p>
                <div className="mt-3 flex justify-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchQuery("");
                      setSelectedCategory("all");
                    }}
                  >
                    Reset Search
                  </Button>
                  <Link
                    href="/products"
                    onClick={() => setIsOpen(false)}
                    className="inline-flex h-9 items-center justify-center rounded-full border border-linen bg-white px-4 text-xs font-semibold text-ink hover:bg-surface"
                  >
                    Browse All Products
                  </Link>
                </div>
              </div>
            ) : (
              <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {instantMatches.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/products/${item.slug}${item.storeSlug ? `?store=${encodeURIComponent(item.storeSlug)}` : ""}`}
                      onClick={() => setIsOpen(false)}
                      className="flex w-full items-center gap-3 rounded-xl border border-linen bg-surface/40 p-2.5 text-left transition-colors hover:border-pine hover:bg-surface"
                    >
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-surface-muted">
                        <Image
                          src={item.imageSrc}
                          alt={item.imageAlt}
                          fill
                          sizes="48px"
                          className="object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">
                          {item.name}
                        </p>
                        <p className="truncate text-xs text-ink-muted">
                          {item.storeName} ·{" "}
                          <span className="font-mono font-medium text-pine">
                            {formatCurrencyFromCents(
                              item.priceCents,
                              item.currency ?? "INR"
                            )}
                          </span>
                        </p>
                      </div>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-ink-muted"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
