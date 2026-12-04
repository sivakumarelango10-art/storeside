"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { AlertCircle, ArrowRight, RotateCcw, Store } from "lucide-react";
import { getApiErrorMessage } from "@/lib/api-client";
import { listStorefrontStores } from "@/lib/api/catalog";
import type { PublicStoreSummary } from "@/types/api";
import { SectionHeading } from "@/components/home/section-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/** Multi-tenant independent seller discovery section backed by GET /api/v1/storefront/stores. */
export function SellerDiscovery() {
  const [stores, setStores] = React.useState<PublicStoreSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    const controller = new AbortController();

    void Promise.resolve()
      .then(async () => {
        if (!active) return;
        setLoading(true);
        setErrorMessage(null);
        const { items } = await listStorefrontStores(
          { page: 1, limit: 4 },
          controller.signal
        );
        if (!active) return;
        setStores(items);
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getApiErrorMessage(error));
          setStores([]);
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
  }, [reloadKey]);

  return (
    <section
      id="sellers"
      aria-labelledby="sellers-heading"
      className="border-y border-linen bg-surface py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <SectionHeading
            headingId="sellers-heading"
            eyebrow="Independent Seller Discovery"
            title="Meet the studios behind every StoreSide storefront"
            description="Each merchant runs an independent storefront powered by StoreSide—preserving their own brand voice, craft story, and direct relationship with customers."
          />
          <Badge variant="eco" className="self-start lg:self-auto">
            <Store className="h-3.5 w-3.5" aria-hidden="true" />
            Multi-Tenant Maker Network
          </Badge>
        </div>

        {loading ? (
          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
            {[1, 2].map((slot) => (
              <div
                key={slot}
                className="h-44 animate-pulse rounded-3xl border border-linen bg-white"
              />
            ))}
          </div>
        ) : errorMessage ? (
          <div
            role="alert"
            className="mt-10 flex flex-col items-center justify-center rounded-3xl border border-[#e6cbc4] bg-[#fdf7f5] px-6 py-10 text-center"
          >
            <AlertCircle
              className="h-7 w-7 text-[#9a4633]"
              aria-hidden="true"
            />
            <h3 className="mt-2.5 font-display text-lg font-semibold text-ink">
              Unable to load independent stores
            </h3>
            <p className="mt-1 max-w-md text-xs text-ink-secondary">
              {errorMessage}
            </p>
            <Button
              variant="primary"
              size="sm"
              className="mt-4"
              onClick={() => setReloadKey((k) => k + 1)}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry Stores
            </Button>
          </div>
        ) : stores.length === 0 ? (
          <div className="mt-10 rounded-3xl border border-dashed border-linen bg-white p-10 text-center">
            <p className="font-display text-lg font-semibold text-ink">
              No active independent storefronts yet
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              Create your own StoreSide storefront from your account page to appear in the marketplace directory.
            </p>
          </div>
        ) : (
          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
            {stores.map((seller) => (
              <article
                key={seller.id}
                className="group flex flex-col justify-between gap-5 rounded-3xl border border-linen bg-white p-6 transition-all duration-200 hover:border-[#cfc7b8] hover:shadow-sm sm:flex-row sm:items-center"
              >
                <div className="relative flex h-32 w-full shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-surface-sage text-pine sm:h-36 sm:w-36">
                  {seller.logoUrl ? (
                    <Image
                      src={seller.logoUrl}
                      alt={seller.name}
                      fill
                      sizes="(max-width: 640px) 100vw, 144px"
                      className="object-cover"
                    />
                  ) : (
                    <Store className="h-10 w-10" aria-hidden="true" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs text-ink-muted">
                      @{seller.slug} · {seller.defaultCurrency}
                    </span>
                    <span className="text-xs font-medium text-pine">
                      {seller.productCount}{" "}
                      {seller.productCount === 1 ? "listing" : "listings"}
                    </span>
                  </div>

                  <h3 className="mt-1.5 font-display text-2xl font-semibold text-ink">
                    <Link
                      href={`/stores/${encodeURIComponent(seller.slug)}`}
                      className="hover:text-pine"
                    >
                      {seller.name}
                    </Link>
                  </h3>

                  <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ink-secondary">
                    {seller.description ??
                      "Independent storefront powered by StoreSide."}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-linen pt-3.5">
                    <Link
                      href={`/stores/${encodeURIComponent(seller.slug)}`}
                      className="text-xs font-semibold text-pine hover:underline"
                    >
                      Visit storefront
                    </Link>
                    <Link
                      href={`/products?store=${encodeURIComponent(seller.slug)}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-ink transition-colors hover:text-pine"
                    >
                      View pieces
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Maker Onboarding Callout */}
        <div className="mt-10 flex flex-col items-start justify-between gap-6 rounded-3xl border border-[#cfe0d4] bg-surface-sage p-7 sm:p-9 lg:flex-row lg:items-center">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-[0.14em] text-pine uppercase">
              For Independent Makers &amp; Local Brands
            </p>
            <h3 className="mt-1.5 font-display text-2xl font-semibold text-ink sm:text-3xl">
              Launch your own eco-minded storefront on StoreSide
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-secondary sm:text-base">
              Keep your storefront identity, manage catalog &amp; inventory cleanly, and connect
              with conscious shoppers.
            </p>
          </div>
          <Link
            href="/account#stores"
            className="inline-flex h-12 shrink-0 items-center gap-2 rounded-full bg-pine px-7 text-sm font-semibold text-white transition-colors hover:bg-pine-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
          >
            Open Your Storefront
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
