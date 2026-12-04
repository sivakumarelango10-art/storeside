"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, CreditCard, Info, MapPin, PackageSearch } from "lucide-react";
import { formatCurrencyFromCents } from "@/lib/format";
import { useStorefront } from "@/components/providers/storefront-provider";
import { AccountShell } from "@/components/account/account-shell";
import { Badge } from "@/components/ui/badge";
import { OrderTotalsBreakdown } from "@/components/checkout/order-totals-breakdown";

/** Detailed view for a single demo order (/account/orders/[id]). */
export function OrderDetailClient({ orderId }: { orderId: string }) {
  const { isHydrated, orderHistory } = useStorefront();

  const order = orderHistory.find(
    (entry) => entry.orderReference === orderId
  );

  return (
    <AccountShell
      title={order ? `Order ${order.orderReference}` : "Demo Order Details"}
      subtitle="Simulated order breakdown from your browser's local demo history."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Account", href: "/account" },
        { label: "Orders", href: "/account/orders" },
        { label: orderId },
      ]}
    >
      {!isHydrated ? (
        <div
          role="status"
          aria-label="Loading demo order details"
          className="h-72 animate-pulse rounded-3xl border border-linen bg-surface"
        />
      ) : !order ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-linen bg-surface/65 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-sage text-pine">
            <PackageSearch className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-2xl font-semibold text-ink">
            Demo order not found
          </h2>
          <p className="mt-2 max-w-md text-sm text-ink-secondary">
            Order reference <span className="font-mono">{orderId}</span> was
            not found in your current demo order history.
          </p>
          <Link
            href="/account/orders"
            className="mt-6 inline-flex h-10 items-center gap-2 rounded-full bg-pine px-6 text-xs font-semibold text-white hover:bg-pine-hover"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Order History
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ebd9c1] bg-[#faf3e8]/75 px-4 py-3 text-xs text-[#6b4219]">
            <span className="flex items-center gap-2">
              <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
              <strong>Demo Order:</strong> Simulated frontend data only—not a
              live backend order.
            </span>
            <Badge variant="eco">{order.status}</Badge>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <section className="space-y-3 lg:col-span-7">
              <h2 className="font-display text-xl font-semibold text-ink">
                Items Purchased ({order.totals.itemCount})
              </h2>
              <ul className="space-y-3">
                {order.items.map((item) => (
                  <li
                    key={item.productId}
                    className="flex items-center gap-4 rounded-2xl border border-linen bg-white p-4"
                  >
                    <Link
                      href={`/products/${item.slug}`}
                      className="relative h-18 w-18 shrink-0 overflow-hidden rounded-xl bg-surface-muted"
                    >
                      <Image
                        src={item.imageSrc}
                        alt={item.imageAlt}
                        fill
                        sizes="72px"
                        className="object-cover"
                      />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-pine">
                        by {item.storeName}
                      </p>
                      <Link
                        href={`/products/${item.slug}`}
                        className="block truncate font-display text-base font-semibold text-ink hover:text-pine"
                      >
                        {item.name}
                      </Link>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        Qty {item.quantity} ×{" "}
                        {formatCurrencyFromCents(item.unitPriceCents)}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-semibold text-ink">
                      {formatCurrencyFromCents(item.lineTotalCents)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <aside className="lg:col-span-5">
              <div className="rounded-3xl border border-linen bg-surface/75 p-6">
                <div className="space-y-4 text-sm">
                  <div>
                    <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-ink-muted uppercase">
                      <MapPin
                        className="h-3.5 w-3.5 text-pine"
                        aria-hidden="true"
                      />
                      Delivery Address
                    </p>
                    <address className="mt-1.5 not-italic leading-relaxed text-ink-secondary">
                      <span className="block font-semibold text-ink">
                        {order.customer.fullName}
                      </span>
                      <span className="block">
                        {order.deliveryAddress.houseDetails},{" "}
                        {order.deliveryAddress.street}
                      </span>
                      <span className="block">
                        {order.deliveryAddress.city},{" "}
                        {order.deliveryAddress.state} –{" "}
                        <span className="font-mono font-medium text-ink">
                          {order.deliveryAddress.pinCode}
                        </span>
                      </span>
                    </address>
                  </div>

                  <div className="border-t border-linen pt-4">
                    <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-ink-muted uppercase">
                      <CreditCard
                        className="h-3.5 w-3.5 text-pine"
                        aria-hidden="true"
                      />
                      Payment Method
                    </p>
                    <p className="mt-1 font-semibold text-ink">
                      {order.paymentMethodLabel}
                    </p>
                  </div>
                </div>

                <div className="mt-5">
                  <OrderTotalsBreakdown
                    totals={order.totals}
                    payableLabel="Demo Order Total"
                  />
                </div>

                <Link
                  href="/account/orders"
                  className="mt-6 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border border-linen bg-white text-xs font-semibold text-ink hover:bg-surface"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Back to All Demo Orders
                </Link>
              </div>
            </aside>
          </div>
        </div>
      )}
    </AccountShell>
  );
}
