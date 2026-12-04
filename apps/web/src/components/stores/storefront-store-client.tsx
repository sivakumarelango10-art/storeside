"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  PackageSearch,
  RotateCcw,
  Store,
} from "lucide-react";
import { ApiClientError, getApiErrorMessage } from "@/lib/api-client";
import { getStorefrontStoreByHandle } from "@/lib/api/catalog";
import { mapStorefrontSummaryToProduct } from "@/lib/catalog-mapper";
import type {
  PaginationMeta,
  PublicCategorySummary,
  PublicStoreSummary,
} from "@/types/api";
import type { Product } from "@/types/catalog";
import { useStorefront } from "@/components/providers/storefront-provider";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProductCard } from "@/components/home/product-card";

interface StorefrontStoreClientProps {
  handle: string;
}

/** Public storefront store detail & product catalog backed by GET /api/v1/storefront/stores/:handle. */
export function StorefrontStoreClient({ handle }: StorefrontStoreClientProps) {
  const { wishlistIds, toggleWishlist, addToBag } = useStorefront();

  const [store, setStore] = React.useState<PublicStoreSummary | null>(null);
  const [categories, setCategories] = React.useState<PublicCategorySummary[]>(
    []
  );
  const [products, setProducts] = React.useState<Product[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta>({
    page: 1,
    limit: 12,
    total: 0,
    totalPages: 0,
  });
  const [selectedCategory, setSelectedCategory] = React.useState<string>("all");
  const [page, setPage] = React.useState(1);
  const [loading, setLoading] = React.useState(true);
  const [notFoundState, setNotFoundState] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    const controller = new AbortController();

    void Promise.resolve()
      .then(async () => {
        if (!active) return;
        setLoading(true);
        setNotFoundState(false);
        setErrorMessage(null);
        const detail = await getStorefrontStoreByHandle(
          handle,
          {
            page,
            limit: 12,
            categorySlug:
              selectedCategory !== "all" ? selectedCategory : undefined,
          },
          controller.signal
        );
        if (!active) return;
        setStore(detail.store);
        setCategories(detail.categories);
        setProducts(detail.products.map(mapStorefrontSummaryToProduct));
        setMeta(detail.productsMeta);
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (!active) return;
        if (error instanceof ApiClientError && error.isNotFound) {
          setNotFoundState(true);
          setStore(null);
        } else {
          setErrorMessage(getApiErrorMessage(error));
          setStore(null);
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
  }, [handle, page, selectedCategory, reloadKey]);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="h-36 animate-pulse rounded-3xl bg-surface-muted" />
        <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((slot) => (
            <div
              key={slot}
              className="h-80 animate-pulse rounded-2xl bg-surface-muted"
            />
          ))}
        </div>
      </div>
    );
  }

  if (notFoundState) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-6 lg:px-8">
        <Badge variant="neutral">404 · Store Not Found</Badge>
        <h1 className="mt-4 font-display text-3xl font-semibold text-ink">
          Storefront not found
        </h1>
        <p className="mt-2 text-sm text-ink-secondary">
          The requested StoreSide storefront is unavailable or not active.
        </p>
        <Link
          href="/products"
          className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-pine px-7 text-sm font-semibold text-white hover:bg-pine-hover"
        >
          Browse Marketplace
        </Link>
      </div>
    );
  }

  if (errorMessage || !store) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-6 lg:px-8">
        <div
          role="alert"
          className="flex flex-col items-center rounded-3xl border border-[#e6cbc4] bg-[#fdf7f5] p-8"
        >
          <AlertCircle className="h-8 w-8 text-[#9a4633]" aria-hidden="true" />
          <h1 className="mt-3 font-display text-2xl font-semibold text-ink">
            Unable to load storefront
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            {errorMessage ?? "An unexpected error occurred."}
          </p>
          <Button
            variant="primary"
            size="sm"
            className="mt-5"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Stores", href: "/#sellers" },
          { label: store.name },
        ]}
      />

      <header className="flex flex-col gap-6 rounded-3xl border border-linen bg-surface p-6 sm:flex-row sm:items-center sm:p-8">
        <div className="relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-surface-sage text-pine">
          {store.logoUrl ? (
            <Image
              src={store.logoUrl}
              alt={store.name}
              fill
              sizes="96px"
              className="object-cover"
            />
          ) : (
            <Store className="h-9 w-9" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="eco">Independent Storefront</Badge>
            <span className="font-mono text-xs text-ink-muted">
              @{store.slug} · {store.defaultCurrency}
            </span>
          </div>
          <h1 className="mt-2 font-display text-3xl font-semibold text-ink sm:text-4xl">
            {store.name}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-secondary">
            {store.description ??
              "Curated independent goods fulfilled directly from this studio."}
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="font-mono text-2xl font-semibold text-pine">
            {store.productCount}
          </p>
          <p className="text-xs text-ink-muted">
            {store.productCount === 1 ? "Published product" : "Published products"}
          </p>
        </div>
      </header>

      {categories.length > 0 ? (
        <div className="mt-6 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedCategory("all");
              setPage(1);
            }}
            className={`rounded-full border px-4 py-1.5 text-xs font-semibold cursor-pointer ${
              selectedCategory === "all"
                ? "border-pine bg-pine text-white"
                : "border-linen bg-white text-ink-secondary hover:bg-surface"
            }`}
          >
            All Categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setSelectedCategory(cat.slug);
                setPage(1);
              }}
              className={`rounded-full border px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                selectedCategory === cat.slug
                  ? "border-pine bg-pine text-white"
                  : "border-linen bg-white text-ink-secondary hover:bg-surface"
              }`}
            >
              {cat.name} ({cat.productCount})
            </button>
          ))}
        </div>
      ) : null}

      {products.length === 0 ? (
        <div className="mt-8 flex flex-col items-center justify-center rounded-3xl border border-dashed border-linen bg-surface/60 px-6 py-16 text-center">
          <PackageSearch className="h-8 w-8 text-pine" aria-hidden="true" />
          <h2 className="mt-3 font-display text-xl font-semibold text-ink">
            No published products yet
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Check back soon for new releases from {store.name}.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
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
              aria-label="Store catalog pagination"
              className="mt-8 flex items-center justify-between border-t border-linen pt-6"
            >
              <Button
                variant="outline"
                size="sm"
                disabled={meta.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Previous
              </Button>
              <span className="font-mono text-xs text-ink-secondary">
                Page {meta.page} of {meta.totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={meta.page >= meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
