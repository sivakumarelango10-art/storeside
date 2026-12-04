"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Heart,
  Leaf,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import {
  getCartItemKey,
  useStorefront,
} from "@/components/providers/storefront-provider";
import { formatCurrencyFromCents, majorToCents } from "@/lib/format";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const FREE_SHIPPING_THRESHOLD_CENTS = 200000;
const FLAT_SHIPPING_CENTS = 9900;
const TAX_RATE = 0.05;

/** Shopping cart page backed by server persistence for signed-in shoppers and localStorage for guests. */
export function CartPageClient() {
  const { isAuthenticated } = useAuth();
  const {
    isHydrated,
    bagItems,
    cartStores,
    cartLoading,
    cartError,
    cartWarnings,
    hasBlockingCartIssues,
    totalBagCount,
    bagSubtotalCents,
    bagCurrency,
    updateBagQuantity,
    removeFromBag,
    clearBag,
    refreshCart,
    wishlistCount,
  } = useStorefront();

  const storeShippingCents = cartStores.reduce((sum, group) => {
    const subtotalCents = majorToCents(group.subtotal);
    if (subtotalCents === 0 || subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS) {
      return sum;
    }
    return sum + FLAT_SHIPPING_CENTS;
  }, 0);

  const estimatedTaxCents = Math.round(bagSubtotalCents * TAX_RATE);
  const estimatedOrderTotalCents =
    bagSubtotalCents + storeShippingCents + estimatedTaxCents;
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
            {!isHydrated || cartLoading
              ? "Loading your saved cart items..."
              : `${totalBagCount} ${totalBagCount === 1 ? "item" : "items"} across ${cartStores.length || 0} ${cartStores.length === 1 ? "storefront" : "storefronts"}`}
          </p>
        </div>

        <div className="flex items-center gap-4">
          {isAuthenticated ? (
            <button
              type="button"
              onClick={() => void refreshCart()}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-secondary hover:text-pine cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Revalidate Stock &amp; Price
            </button>
          ) : null}
          <Link
            href="/products"
            className="inline-flex items-center gap-2 text-sm font-semibold text-pine hover:text-pine-hover"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Continue Shopping
          </Link>
        </div>
      </div>

      {cartError ? (
        <div
          role="alert"
          className="mt-6 flex items-center justify-between gap-3 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-sm text-[#9a3b29]"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {cartError}
          </span>
          <Button variant="outline" size="sm" onClick={() => void refreshCart()}>
            Retry
          </Button>
        </div>
      ) : null}

      {cartWarnings.length > 0 ? (
        <div
          role="status"
          className="mt-6 space-y-1.5 rounded-2xl border border-[#e8d5b5] bg-[#fdf8ef] px-4 py-3 text-xs text-[#8a5a19]"
        >
          <p className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            Cart updated with live store pricing &amp; availability:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {cartWarnings.map((w, idx) => (
              <li key={`${w.code}-${w.variantId ?? idx}`}>{w.message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {!isHydrated || (cartLoading && bagItems.length === 0) ? (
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
                {cartStores.length > 1
                  ? `Shopping from ${cartStores.length} independent stores · free shipping per store above ₹2,000.`
                  : remainingForFreeShippingCents === 0
                    ? "Your order qualifies for free plastic-free shipping."
                    : `Add ${formatCurrencyFromCents(remainingForFreeShippingCents, bagCurrency)} more for free plastic-free shipping.`}
              </span>
            </div>

            {hasBlockingCartIssues ? (
              <div
                role="alert"
                className="rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
              >
                One or more items need your attention (out of stock, exceeds remaining stock, or unavailable) before checkout.
              </div>
            ) : null}

            <ul className="space-y-4">
              {bagItems.map((entry) => {
                const { product, quantity, cartItemId } = entry;
                const itemKey = cartItemId ?? getCartItemKey(product);
                const itemCurrency = product.currency ?? bagCurrency;
                const maxAllowed = entry.maxQuantity ?? product.stockCount;
                const isBlocked = Boolean(entry.blockingReason);

                return (
                  <li
                    key={itemKey}
                    className={`flex flex-col gap-4 rounded-2xl border bg-white p-4 sm:flex-row sm:items-center sm:p-5 ${
                      isBlocked ? "border-[#e6cbc4]" : "border-linen"
                    }`}
                  >
                    <Link
                      href={`/products/${product.slug}${product.storeSlug ? `?store=${encodeURIComponent(product.storeSlug)}` : ""}`}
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
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-xs font-medium text-pine">
                              by {product.storeName}
                            </p>
                            {entry.availabilityStatus === "low_stock" ? (
                              <Badge variant="warm">Low stock</Badge>
                            ) : entry.availabilityStatus === "out_of_stock" ||
                              entry.availabilityStatus === "unavailable" ||
                              entry.availabilityStatus === "insufficient_stock" ? (
                              <Badge variant="neutral">Needs update</Badge>
                            ) : (
                              <Badge variant="eco">In stock</Badge>
                            )}
                          </div>
                          <h2 className="mt-0.5 font-display text-lg font-semibold text-ink">
                            <Link
                              href={`/products/${product.slug}${product.storeSlug ? `?store=${encodeURIComponent(product.storeSlug)}` : ""}`}
                              className="hover:text-pine"
                            >
                              {product.name}
                            </Link>
                          </h2>
                          <p className="mt-0.5 text-xs text-ink-secondary">
                            {product.variantTitle ? `${product.variantTitle} · ` : ""}
                            {product.sku ? `SKU ${product.sku} · ` : ""}
                            Unit price{" "}
                            <span className="font-mono font-medium text-ink">
                              {formatCurrencyFromCents(
                                product.priceCents,
                                itemCurrency
                              )}
                            </span>
                          </p>
                          {entry.blockingReason ? (
                            <p className="mt-1.5 text-xs font-medium text-[#9a3b29]">
                              {entry.blockingReason}
                            </p>
                          ) : null}
                        </div>

                        <p className="font-mono text-base font-semibold text-ink">
                          {formatCurrencyFromCents(
                            product.priceCents * quantity,
                            itemCurrency
                          )}
                        </p>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-linen pt-3.5">
                        <div className="flex items-center gap-3">
                          <div className="inline-flex items-center rounded-full border border-linen bg-surface">
                            <button
                              type="button"
                              onClick={() =>
                                updateBagQuantity(itemKey, quantity - 1)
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
                                updateBagQuantity(itemKey, quantity + 1)
                              }
                              disabled={maxAllowed <= 0 || quantity >= maxAllowed}
                              aria-label={`Increase quantity of ${product.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-r-full text-ink-secondary hover:bg-white disabled:opacity-40 cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                          <span className="text-xs text-ink-muted">
                            {product.availableStock === null ||
                            product.availableStock === undefined
                              ? "In stock"
                              : `${Math.max(0, product.availableStock)} available`}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeFromBag(itemKey)}
                          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-ink-secondary transition-colors hover:bg-surface hover:text-[#9a3b29] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Remove
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="flex justify-end">
              <Button variant="ghost" size="sm" onClick={() => clearBag()}>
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
                <Badge variant="eco">
                  {isAuthenticated ? "Synced Cart" : "Guest Bag"}
                </Badge>
              </div>

              <dl className="mt-5 space-y-3 border-t border-linen pt-4 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-ink-secondary">
                    Subtotal ({totalBagCount}{" "}
                    {totalBagCount === 1 ? "item" : "items"})
                  </dt>
                  <dd className="font-mono font-semibold text-ink">
                    {formatCurrencyFromCents(bagSubtotalCents, bagCurrency)}
                  </dd>
                </div>

                <div className="flex items-center justify-between">
                  <dt className="text-ink-secondary">
                    Plastic-Free Shipping (Est.)
                  </dt>
                  <dd className="font-mono font-semibold text-pine">
                    {storeShippingCents === 0
                      ? "Free"
                      : formatCurrencyFromCents(storeShippingCents, bagCurrency)}
                  </dd>
                </div>

                <div className="flex items-center justify-between">
                  <dt className="text-ink-secondary">Estimated Tax (5%)</dt>
                  <dd className="font-mono text-sm font-medium text-ink">
                    {formatCurrencyFromCents(estimatedTaxCents, bagCurrency)}
                  </dd>
                </div>

                <div className="flex items-center justify-between border-t border-linen pt-4 text-base">
                  <dt className="font-semibold text-ink">
                    Estimated Total
                  </dt>
                  <dd className="font-mono text-xl font-semibold text-ink">
                    {formatCurrencyFromCents(
                      estimatedOrderTotalCents,
                      bagCurrency
                    )}
                  </dd>
                </div>
              </dl>

              <div className="mt-6 space-y-3">
                {hasBlockingCartIssues ? (
                  <Button variant="primary" size="lg" className="w-full" disabled>
                    Resolve Stock Issues to Checkout
                  </Button>
                ) : isAuthenticated ? (
                  <Link
                    href="/checkout"
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-pine px-6 text-sm font-semibold text-white transition-colors hover:bg-pine-hover"
                  >
                    Proceed to Checkout
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                ) : (
                  <Link
                    href="/login?next=%2Fcheckout"
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-pine px-6 text-sm font-semibold text-white transition-colors hover:bg-pine-hover"
                  >
                    Sign in to Checkout
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                )}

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
                Final totals and inventory are re-verified by the StoreSide backend at checkout.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
