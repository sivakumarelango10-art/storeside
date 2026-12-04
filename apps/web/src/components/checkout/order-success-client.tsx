"use client";

import Image from "next/image";
import Link from "next/link";
import {
  CheckCircle2,
  CreditCard,
  Info,
  Leaf,
  MapPin,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { formatCurrencyFromCents } from "@/lib/format";
import { useStorefront } from "@/components/providers/storefront-provider";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { OrderTotalsBreakdown } from "@/components/checkout/order-totals-breakdown";

/** Client-side demo order confirmation page rendered after valid demo checkout submission. */
export function OrderSuccessClient() {
  const { isHydrated, lastDemoOrder } = useStorefront();

  if (!isHydrated) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <div
          role="status"
          aria-label="Loading demo order confirmation"
          className="space-y-6"
        >
          <div className="h-36 animate-pulse rounded-3xl border border-linen bg-surface" />
          <div className="h-72 animate-pulse rounded-3xl border border-linen bg-surface" />
        </div>
      </div>
    );
  }

  if (!lastDemoOrder) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/" },
            { label: "Demo Order Confirmation" },
          ]}
        />
        <div className="mt-4 flex flex-col items-center justify-center rounded-3xl border border-dashed border-linen bg-surface/65 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-sage text-pine">
            <ShoppingBag className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-semibold text-ink sm:text-3xl">
            No recent demo order found
          </h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-secondary">
            Add items to your cart and complete the demonstration checkout flow
            to view a confirmation summary here.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/products"
              className="inline-flex h-11 items-center justify-center rounded-full bg-pine px-7 text-sm font-semibold text-white transition-colors hover:bg-pine-hover"
            >
              Continue Shopping
            </Link>
            <Link
              href="/cart"
              className="inline-flex h-11 items-center justify-center rounded-full border border-linen bg-white px-6 text-sm font-semibold text-ink transition-colors hover:bg-surface"
            >
              Go to Cart
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const formattedDate = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(lastDemoOrder.createdAt));

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Checkout", href: "/checkout" },
          { label: "Demo Order Confirmation" },
        ]}
      />

      {/* Demo Banner */}
      <div className="rounded-3xl border border-[#cfe0d4] bg-surface-sage p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-pine text-white">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="warm">Demo Order — Client-Side Preview</Badge>
                <Badge variant="eco">
                  <Leaf className="h-3 w-3" aria-hidden="true" />
                  Plastic-Free Parcel
                </Badge>
              </div>
              <h1 className="mt-2.5 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
                Demo order confirmed
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                Thank you,{" "}
                <span className="font-semibold text-ink">
                  {lastDemoOrder.customer.fullName}
                </span>
                . Your cart has been cleared and this demonstration summary was
                generated locally on{" "}
                <span className="font-medium text-ink">{formattedDate}</span>.
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-[#cfe0d4] bg-white px-4 py-3 text-left sm:text-right">
            <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
              Demo Order Reference
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-pine">
              {lastDemoOrder.orderReference}
            </p>
          </div>
        </div>

        <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-[#ebd9c1] bg-white/90 px-4 py-3 text-xs leading-relaxed text-[#6b4219]">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <strong>Prototype Notice:</strong> This is a simulated frontend
            order confirmation. No backend order record was created and no
            payment was processed.
          </p>
        </div>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-12">
        {/* Ordered Products */}
        <section
          aria-labelledby="ordered-items-heading"
          className="space-y-4 lg:col-span-7"
        >
          <h2
            id="ordered-items-heading"
            className="font-display text-xl font-semibold text-ink"
          >
            Ordered Goods ({lastDemoOrder.totals.itemCount})
          </h2>

          <ul className="space-y-3">
            {lastDemoOrder.items.map((item) => (
              <li
                key={item.productId}
                className="flex items-center gap-4 rounded-2xl border border-linen bg-white p-4"
              >
                <Link
                  href={`/products/${item.slug}`}
                  className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-surface-muted"
                >
                  <Image
                    src={item.imageSrc}
                    alt={item.imageAlt}
                    fill
                    sizes="80px"
                    className="object-cover"
                  />
                </Link>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-pine">
                    {item.categoryLabel} · by {item.storeName}
                  </p>
                  <h3 className="mt-0.5 truncate font-display text-base font-semibold text-ink">
                    <Link
                      href={`/products/${item.slug}`}
                      className="hover:text-pine"
                    >
                      {item.name}
                    </Link>
                  </h3>
                  <p className="mt-1 text-xs text-ink-muted">
                    Qty {item.quantity} ×{" "}
                    <span className="font-mono">
                      {formatCurrencyFromCents(item.unitPriceCents)}
                    </span>
                  </p>
                </div>
                <p className="font-mono text-sm font-semibold text-ink">
                  {formatCurrencyFromCents(item.lineTotalCents)}
                </p>
              </li>
            ))}
          </ul>
        </section>

        {/* Address, Payment & Totals */}
        <aside
          aria-label="Demo order details"
          className="space-y-5 lg:col-span-5"
        >
          <div className="rounded-3xl border border-linen bg-surface/75 p-6">
            <h2 className="font-display text-xl font-semibold text-ink">
              Order &amp; Delivery Summary
            </h2>

            <div className="mt-5 space-y-4 border-t border-linen pt-4 text-sm">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-ink-muted uppercase">
                  <MapPin className="h-3.5 w-3.5 text-pine" aria-hidden="true" />
                  Delivery Address
                </p>
                <address className="mt-1.5 not-italic leading-relaxed text-ink-secondary">
                  <span className="block font-semibold text-ink">
                    {lastDemoOrder.customer.fullName}
                  </span>
                  <span className="block">
                    {lastDemoOrder.deliveryAddress.houseDetails},{" "}
                    {lastDemoOrder.deliveryAddress.street}
                  </span>
                  <span className="block">
                    {lastDemoOrder.deliveryAddress.city},{" "}
                    {lastDemoOrder.deliveryAddress.state} –{" "}
                    <span className="font-mono font-medium text-ink">
                      {lastDemoOrder.deliveryAddress.pinCode}
                    </span>
                  </span>
                  {lastDemoOrder.deliveryAddress.landmark ? (
                    <span className="block text-xs text-ink-muted">
                      Landmark: {lastDemoOrder.deliveryAddress.landmark}
                    </span>
                  ) : null}
                  <span className="mt-1 block text-xs text-ink-muted">
                    {lastDemoOrder.customer.email} ·{" "}
                    {lastDemoOrder.customer.mobileNumber}
                  </span>
                </address>
              </div>

              <div className="border-t border-linen pt-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-ink-muted uppercase">
                  <CreditCard
                    className="h-3.5 w-3.5 text-pine"
                    aria-hidden="true"
                  />
                  Selected Payment Method
                </p>
                <p className="mt-1.5 font-semibold text-ink">
                  {lastDemoOrder.paymentMethodLabel}
                </p>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted">
                  <Sparkles
                    className="h-3.5 w-3.5 text-pine"
                    aria-hidden="true"
                  />
                  Demo selection only — payment gateway not yet connected.
                </p>
              </div>
            </div>

            <div className="mt-5">
              <OrderTotalsBreakdown
                totals={lastDemoOrder.totals}
                payableLabel="Demo Order Total"
              />
            </div>

            <div className="mt-6 space-y-3">
              <Link
                href="/products"
                className="inline-flex h-12 w-full items-center justify-center rounded-full bg-pine px-7 text-sm font-semibold text-white transition-colors hover:bg-pine-hover"
              >
                Continue Shopping
              </Link>
              <Link
                href="/"
                className="inline-flex h-11 w-full items-center justify-center rounded-full border border-linen bg-white px-6 text-sm font-semibold text-ink transition-colors hover:bg-surface"
              >
                Return to Homepage
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
