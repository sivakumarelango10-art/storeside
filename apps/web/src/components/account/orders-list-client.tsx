"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Package } from "lucide-react";
import { formatCurrencyFromCents } from "@/lib/format";
import { useStorefront } from "@/components/providers/storefront-provider";
import { AccountShell } from "@/components/account/account-shell";
import { Badge } from "@/components/ui/badge";

/** Demo order history list at /account/orders. */
export function OrdersListClient() {
  const { isHydrated, orderHistory } = useStorefront();

  return (
    <AccountShell
      title="Demo Order History"
      subtitle="Review simulated StoreSide orders placed in this browser or seeded for preview."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Account", href: "/account" },
        { label: "Orders" },
      ]}
    >
      {!isHydrated ? (
        <div role="status" aria-label="Loading demo orders" className="space-y-4">
          {[1, 2].map((slot) => (
            <div
              key={slot}
              className="h-36 animate-pulse rounded-3xl border border-linen bg-surface"
            />
          ))}
        </div>
      ) : orderHistory.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-linen bg-surface/65 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-sage text-pine">
            <Package className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-2xl font-semibold text-ink">
            No demo orders yet
          </h2>
          <p className="mt-2 max-w-md text-sm text-ink-secondary">
            Complete a checkout demonstration to see your demo orders listed
            here.
          </p>
          <Link
            href="/products"
            className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-pine px-7 text-sm font-semibold text-white hover:bg-pine-hover"
          >
            Browse Products
          </Link>
        </div>
      ) : (
        <ul className="space-y-4">
          {orderHistory.map((order) => (
            <li
              key={order.orderReference}
              className="rounded-3xl border border-linen bg-white p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-linen pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-pine">
                      {order.orderReference}
                    </span>
                    <Badge variant="eco">{order.status}</Badge>
                    <Badge variant="warm">Demo Data</Badge>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">
                    Placed{" "}
                    {new Intl.DateTimeFormat("en-US", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(order.createdAt))}{" "}
                    · Payment: {order.paymentMethodLabel}
                  </p>
                </div>

                <div className="text-left sm:text-right">
                  <p className="text-xs text-ink-muted">Demo Total</p>
                  <p className="font-mono text-lg font-semibold text-ink">
                    {formatCurrencyFromCents(order.totals.payableTotalCents)}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex -space-x-2">
                    {order.items.slice(0, 3).map((item) => (
                      <div
                        key={item.productId}
                        className="relative h-12 w-12 overflow-hidden rounded-xl border-2 border-white bg-surface-muted"
                      >
                        <Image
                          src={item.imageSrc}
                          alt={item.imageAlt}
                          fill
                          sizes="48px"
                          className="object-cover"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="text-sm">
                    <p className="font-medium text-ink">
                      {order.items.map((item) => item.name).join(", ")}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {order.totals.itemCount}{" "}
                      {order.totals.itemCount === 1 ? "item" : "items"} · Ships
                      to {order.deliveryAddress.city},{" "}
                      {order.deliveryAddress.pinCode}
                    </p>
                  </div>
                </div>

                <Link
                  href={`/account/orders/${order.orderReference}`}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full border border-linen bg-surface px-5 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted"
                >
                  View Order Details
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </AccountShell>
  );
}
