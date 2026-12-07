"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  RotateCcw,
  Search,
  Store,
} from "lucide-react";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getApiErrorMessage } from "@/lib/api-client";
import { listStorefrontStores } from "@/lib/api/catalog";
import type { PublicStoreSummary } from "@/types/api";

export function StorefrontDirectoryClient() {
  const [stores, setStores] = React.useState<PublicStoreSummary[]>([]);
  const [search, setSearch] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    const controller = new AbortController();

    void Promise.resolve().then(async () => {
      setLoading(true);
      setErrorMessage(null);
      try {
        const res = await listStorefrontStores(
          { page: 1, limit: 24, ...(search.trim() ? { search: search.trim() } : {}) },
          controller.signal
        );
        if (!active) return;
        setStores(res.items);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getApiErrorMessage(error));
          setStores([]);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [search, reloadNonce]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Independent Stores" },
        ]}
      />

      <div className="flex flex-col justify-between gap-4 border-b border-linen pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            Independent Maker Storefronts
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            Browse verified independent merchants hosted on StoreSide.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter storefronts..."
            aria-label="Filter storefronts"
            className="pl-10"
          />
        </div>
      </div>

      {loading ? (
        <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((slot) => (
            <div
              key={slot}
              className="h-44 animate-pulse rounded-3xl border border-linen bg-surface"
            />
          ))}
        </div>
      ) : errorMessage ? (
        <div
          role="alert"
          className="mt-8 flex flex-col items-center justify-center rounded-3xl border border-[#e6cbc4] bg-[#fdf7f5] px-6 py-10 text-center"
        >
          <AlertCircle className="h-6 w-6 text-[#9a3b29]" aria-hidden="true" />
          <p className="mt-2 text-sm font-semibold text-ink">{errorMessage}</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="mt-4"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Try Again
          </Button>
        </div>
      ) : stores.length === 0 ? (
        <div className="mt-8 rounded-3xl border border-dashed border-linen bg-surface/60 px-6 py-14 text-center">
          <Store className="mx-auto h-9 w-9 text-pine" aria-hidden="true" />
          <h2 className="mt-3 font-display text-xl font-semibold text-ink">
            No storefronts matched
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Try clearing your filter or explore all published goods instead.
          </p>
          <Link
            href="/products"
            className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-pine px-6 text-xs font-semibold text-white hover:bg-pine-hover"
          >
            Browse All Products
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {stores.map((store) => (
            <article
              key={store.id}
              className="flex flex-col justify-between rounded-3xl border border-linen bg-white p-6 shadow-xs transition-all hover:border-[#cfc7b8] hover:shadow-md"
            >
              <div>
                <div className="flex items-center gap-3">
                  {store.logoUrl ? (
                    <div className="relative h-12 w-12 overflow-hidden rounded-2xl border border-linen bg-surface">
                      <Image
                        src={store.logoUrl}
                        alt={store.name}
                        fill
                        sizes="48px"
                        className="object-cover"
                      />
                    </div>
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-linen bg-surface-sage text-pine">
                      <Store className="h-5 w-5" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-xl font-semibold text-ink">
                      {store.name}
                    </h2>
                    <p className="truncate font-mono text-xs text-ink-muted">
                      @{store.slug}
                    </p>
                  </div>
                </div>
                {store.description ? (
                  <p className="mt-3 line-clamp-3 text-sm text-ink-secondary">
                    {store.description}
                  </p>
                ) : null}
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-linen pt-4 text-xs">
                <span className="font-mono text-ink-muted">
                  {store.productCount} product(s)
                </span>
                <Link
                  href={`/stores/${store.slug}`}
                  className="inline-flex items-center gap-1 font-semibold text-pine hover:text-pine-hover"
                >
                  Visit Storefront
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
