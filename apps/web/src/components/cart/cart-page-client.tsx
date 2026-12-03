"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Heart,
  Leaf,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { formatCurrencyFromCents } from "@/lib/format";
import { useStorefront } from "@/components/providers/storefront-provider";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const FREE_SHIPPING_THRESHOLD_CENTS = 7500;
const FLAT_SHIPPING_CENTS = 600;

/** Interactive shopping cart page with quantity updates, removal, and UI-only checkout preview. */
export function CartPageClient() {
  const {
    isHydrated,
    bagItems,
    totalBagCount,
    bagSubtotalCents,
    updateBagQuantity,
    removeFromBag,
    clearBag,
    wishlistCount,
  } = useStorefront();

  const [checkoutNoticeOpen, setCheckoutNoticeOpen] = React.useState(false);

  const qualifiesFreeShipping =
    bagSubtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS;
  const estimatedShippingCents =
    bagItems.length === 0 || qualifiesFreeShipping ? 0 : FLAT_SHIPPING_CENTS;
  const estimatedOrderTotalCents = bagSubtotalCents + estimatedShippingCents;
  const remainingForFreeShippingCents = Math.max(
    0,
    FREE_SHIPPING_THRESHOLD_CENTS - bagSubtotalCents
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
                {qualifiesFreeShipping
                  ? "Your order qualifies for free plastic-free carbon-measured shipping."
                  : `Add ${formatCurrencyFromCents(remainingForFreeShippingCents)} more for free plastic-free shipping.`}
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
          <aside
            aria-label="Order summary"
            className="lg:col-span-4"
          >
            <div className="sticky top-24 rounded-3xl border border-linen bg-surface/75 p-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xl font-semibold text-ink">
                  Order Summary
                </h2>
                <Badge variant="neutral">UI Preview</Badge>
              </div>

              <dl className="mt-5 space-y-3 border-t border-linen pt-4 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-ink-secondary">
                    Subtotal ({totalBagCount}{" "}
                    {totalBagCount === 1 ? "item" : "items"})
                  </dt>
                  <dd className="font-mono font-semibold text-ink">
                    {formatCurrencyFromCents(bagSubtotalCents)}
                  </dd>
                </div>

                <div className="flex items-center justify-between">
                  <dt className="text-ink-secondary">
                    Plastic-Free Shipping (Est.)
                  </dt>
                  <dd className="font-mono font-semibold text-pine">
                    {estimatedShippingCents === 0
                      ? "Free"
                      : formatCurrencyFromCents(estimatedShippingCents)}
                  </dd>
                </div>

                <div className="flex items-center justify-between">
                  <dt className="text-ink-secondary">Estimated Tax</dt>
                  <dd className="text-xs text-ink-muted">
                    Calculated at checkout
                  </dd>
                </div>

                <div className="flex items-center justify-between border-t border-linen pt-4 text-base">
                  <dt className="font-semibold text-ink">
                    Estimated Order Total
                  </dt>
                  <dd className="font-mono text-xl font-semibold text-ink">
                    {formatCurrencyFromCents(estimatedOrderTotalCents)}
                  </dd>
                </div>
              </dl>

              <div className="mt-6 space-y-3">
                <Button
                  variant="primary"
                  size="lg"
                  className="w-full"
                  onClick={() => setCheckoutNoticeOpen((open) => !open)}
                >
                  Proceed to Checkout
                </Button>

                <Link
                  href="/products"
                  className="inline-flex h-11 w-full items-center justify-center rounded-full border border-linen bg-white px-6 text-sm font-semibold text-ink transition-colors hover:bg-surface"
                >
                  Continue Shopping
                </Link>
              </div>

              {checkoutNoticeOpen ? (
                <div
                  role="status"
                  className="mt-4 rounded-2xl border border-[#cfe0d4] bg-white p-4 text-xs leading-relaxed text-ink-secondary"
                >
                  <p className="flex items-center gap-1.5 font-semibold text-pine">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    UI-Only Checkout Flow
                  </p>
                  <p className="mt-1">
                    Server-side price validation, stock reservations, and
                    payment processing connect in the backend integration phase.
                    No payment was processed.
                  </p>
                </div>
              ) : null}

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
