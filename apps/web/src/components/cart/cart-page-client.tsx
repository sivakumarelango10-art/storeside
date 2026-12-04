"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Heart,
  Leaf,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { calculateOrderTotals } from "@/lib/checkout";
import { formatCurrencyFromCents } from "@/lib/format";
import { useStorefront } from "@/components/providers/storefront-provider";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { OrderTotalsBreakdown } from "@/components/checkout/order-totals-breakdown";

/** Interactive shopping cart page with quantity updates, removal, and checkout link. */
export function CartPageClient() {
  const {
    isHydrated,
    bagItems,
    totalBagCount,
    updateBagQuantity,
    removeFromBag,
    clearBag,
    wishlistCount,
  } = useStorefront();

  const totals = React.useMemo(
    () => calculateOrderTotals(bagItems),
    [bagItems]
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Shopping Cart" },
        ]}
      />

      <div className="flex flex-col justify-between gap-4 border-b border-linen pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            Your Shopping Cart
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            {!isHydrated
              ? "Loading your saved session items..."
              : `${totalBagCount} ${totalBagCount === 1 ? "item" : "items"} gathered across independent stores`}
          </p>
        </div>

        <Link
          href="/products"
          className="inline-flex items-center gap-2 text-sm font-semibold text-pine hover:text-pine-hover"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Continue Shopping
        </Link>
      </div>

      {!isHydrated ? (
        <div
          role="status"
          aria-label="Loading shopping cart"
          className="mt-8 grid gap-8 lg:grid-cols-12"
        >
          <div className="space-y-4 lg:col-span-8">
            {[1, 2].map((slot) => (
              <div
                key={slot}
                className="h-32 animate-pulse rounded-2xl border border-linen bg-surface"
              />
            ))}
          </div>
          <div className="h-64 animate-pulse rounded-2xl border border-linen bg-surface lg:col-span-4" />
        </div>
      ) : bagItems.length === 0 ? (
        <div className="mt-10 flex flex-col items-center justify-center rounded-3xl border border-dashed border-linen bg-surface/65 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-sage text-pine">
            <ShoppingBag className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-2xl font-semibold text-ink">
            Your StoreSide cart is empty
          </h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-secondary">
            Discover handcrafted ceramics, organic textiles, and botanical goods
            ready to ship plastic-free.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/products"
              className="inline-flex h-11 items-center justify-center rounded-full bg-pine px-7 text-sm font-semibold text-white transition-colors hover:bg-pine-hover"
            >
              Continue Shopping
            </Link>
            {wishlistCount > 0 ? (
              <Link
                href="/wishlist"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-linen bg-white px-6 text-sm font-semibold text-ink transition-colors hover:bg-surface"
              >
                <Heart className="h-4 w-4 text-pine" aria-hidden="true" />
                View Saved Wishlist ({wishlistCount})
              </Link>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="mt-8 grid gap-8 lg:grid-cols-12">
          {/* Cart Items */}
          <section aria-label="Cart items" className="space-y-4 lg:col-span-8">
            <div className="flex items-center justify-between rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine">
              <span className="inline-flex items-center gap-2">
                <Leaf className="h-4 w-4 shrink-0" aria-hidden="true" />
                {totals.qualifiesFreeShipping
                  ? "Your order qualifies for free plastic-free carbon-measured shipping."
                  : `Add ${formatCurrencyFromCents(totals.remainingForFreeShippingCents)} more for free plastic-free shipping.`}
              </span>
            </div>

            <ul className="space-y-4">
              {bagItems.map(({ product, quantity }) => (
                <li
                  key={product.id}
                  className="flex flex-col gap-4 rounded-2xl border border-linen bg-white p-4 sm:flex-row sm:items-center sm:p-5"
                >
                  <Link
                    href={`/products/${product.slug}`}
                    className="relative aspect-square w-full shrink-0 overflow-hidden rounded-xl bg-surface-muted sm:h-28 sm:w-28"
                  >
                    <Image
                      src={product.imageSrc}
                      alt={product.imageAlt}
                      fill
                      sizes="(max-width: 640px) 100vw, 112px"
                      className="object-cover"
                    />
                  </Link>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-pine">
                          {product.categoryLabel} · by {product.storeName}
                        </p>
                        <h2 className="mt-0.5 font-display text-lg font-semibold text-ink">
                          <Link
                            href={`/products/${product.slug}`}
                            className="hover:text-pine"
                          >
                            {product.name}
                          </Link>
                        </h2>
                        <p className="mt-0.5 text-xs text-ink-secondary">
                          {product.materialNote} · Unit price{" "}
                          <span className="font-mono font-medium text-ink">
                            {formatCurrencyFromCents(product.priceCents)}
                          </span>
                        </p>
                      </div>

                      <p className="font-mono text-base font-semibold text-ink">
                        {formatCurrencyFromCents(
                          product.priceCents * quantity
                        )}
                      </p>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-linen pt-3.5">
                      <div className="flex items-center gap-3">
                        <div className="inline-flex items-center rounded-full border border-linen bg-surface">
                          <button
                            type="button"
                            onClick={() =>
                              updateBagQuantity(product.id, quantity - 1)
                            }
                            aria-label={`Decrease quantity of ${product.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-l-full text-ink-secondary hover:bg-white cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <span
                            aria-label={`Quantity of ${product.name}`}
                            className="min-w-8 text-center font-mono text-xs font-semibold text-ink"
                          >
                            {quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateBagQuantity(product.id, quantity + 1)
                            }
                            disabled={quantity >= product.stockCount}
                            aria-label={`Increase quantity of ${product.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-r-full text-ink-secondary hover:bg-white disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <span className="text-xs text-ink-muted">
                          {product.stockCount} in stock
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeFromBag(product.id)}
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-ink-secondary transition-colors hover:bg-surface hover:text-[#9a3b29] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Remove
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            <div className="flex justify-end">
              <Button variant="ghost" size="sm" onClick={clearBag}>
                Clear Cart
              </Button>
            </div>
          </section>

          {/* Order Summary Sidebar */}
          <aside aria-label="Order summary" className="lg:col-span-4">
            <div className="sticky top-24 rounded-3xl border border-linen bg-surface/75 p-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xl font-semibold text-ink">
                  Order Summary
                </h2>
                <Badge variant="neutral">Live Cart</Badge>
              </div>

              <div className="mt-5">
                <OrderTotalsBreakdown
                  totals={totals}
                  payableLabel="Estimated Order Total"
                />
              </div>

              {totals.remainingForBundleDiscountCents > 0 ? (
                <p className="mt-4 rounded-xl border border-linen bg-white px-3.5 py-2.5 text-xs text-ink-secondary">
                  Add{" "}
                  <span className="font-mono font-semibold text-pine">
                    {formatCurrencyFromCents(
                      totals.remainingForBundleDiscountCents
                    )}
                  </span>{" "}
                  more for the 10% Studio Eco-Bundle discount.
                </p>
              ) : null}

              <div className="mt-6 space-y-3">
                <Link
                  href="/checkout"
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-pine px-7 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-pine-hover"
                >
                  Proceed to Checkout
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>

                <Link
                  href="/products"
                  className="inline-flex h-11 w-full items-center justify-center rounded-full border border-linen bg-white px-6 text-sm font-semibold text-ink transition-colors hover:bg-surface"
                >
                  Continue Shopping
                </Link>
              </div>

              <p className="mt-5 flex items-center gap-2 text-xs text-ink-muted">
                <ShieldCheck
                  className="h-4 w-4 shrink-0 text-pine"
                  aria-hidden="true"
                />
                Direct fulfillment from verified independent StoreSide makers.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
