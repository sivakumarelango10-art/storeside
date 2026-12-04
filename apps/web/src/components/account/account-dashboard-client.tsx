"use client";

import Link from "next/link";
import {
  ArrowRight,
  Heart,
  MapPin,
  Package,
  User,
} from "lucide-react";
import { formatCurrencyFromCents } from "@/lib/format";
import { useStorefront } from "@/components/providers/storefront-provider";
import { AccountShell } from "@/components/account/account-shell";
import { Badge } from "@/components/ui/badge";

/** Responsive customer account overview dashboard with shortcuts and recent demo orders. */
export function AccountDashboardClient() {
  const {
    isHydrated,
    customerProfile,
    orderHistory,
    savedAddresses,
    wishlistCount,
  } = useStorefront();

  const defaultAddress =
    savedAddresses.find((addr) => addr.isDefault) ?? savedAddresses[0] ?? null;
  const recentOrders = orderHistory.slice(0, 2);

  return (
    <AccountShell
      title={
        isHydrated
          ? `Hello, ${customerProfile.fullName.split(" ")[0]}`
          : "Customer Account"
      }
      subtitle="Manage your demo profile, saved delivery addresses, wishlist, and simulated order history."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Account" },
      ]}
    >
      {!isHydrated ? (
        <div role="status" aria-label="Loading account overview" className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            {[1, 2, 3].map((slot) => (
              <div
                key={slot}
                className="h-28 animate-pulse rounded-2xl border border-linen bg-surface"
              />
            ))}
          </div>
          <div className="h-64 animate-pulse rounded-3xl border border-linen bg-surface" />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Quick Stats */}
          <div className="grid gap-4 sm:grid-cols-3">
            <Link
              href="/account/orders"
              className="group rounded-2xl border border-linen bg-white p-5 transition-colors hover:border-[#cfc7b8] hover:bg-surface/60"
            >
              <div className="flex items-center justify-between text-ink-muted">
                <span className="text-xs font-semibold tracking-wider uppercase">
                  Demo Orders
                </span>
                <Package className="h-4 w-4 text-pine" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-3xl font-semibold text-ink">
                {orderHistory.length}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-pine group-hover:underline">
                View order history
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </p>
            </Link>

            <Link
              href="/wishlist"
              className="group rounded-2xl border border-linen bg-white p-5 transition-colors hover:border-[#cfc7b8] hover:bg-surface/60"
            >
              <div className="flex items-center justify-between text-ink-muted">
                <span className="text-xs font-semibold tracking-wider uppercase">
                  Saved Wishlist
                </span>
                <Heart className="h-4 w-4 text-pine" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-3xl font-semibold text-ink">
                {wishlistCount}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-pine group-hover:underline">
                Open wishlist
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </p>
            </Link>

            <Link
              href="/account/addresses"
              className="group rounded-2xl border border-linen bg-white p-5 transition-colors hover:border-[#cfc7b8] hover:bg-surface/60"
            >
              <div className="flex items-center justify-between text-ink-muted">
                <span className="text-xs font-semibold tracking-wider uppercase">
                  Saved Addresses
                </span>
                <MapPin className="h-4 w-4 text-pine" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-3xl font-semibold text-ink">
                {savedAddresses.length}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-pine group-hover:underline">
                Manage addresses
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </p>
            </Link>
          </div>

          {/* Profile & Default Address Cards */}
          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-3xl border border-linen bg-surface/65 p-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-ink">
                  <User className="h-4 w-4 text-pine" aria-hidden="true" />
                  Profile Summary
                </h2>
                <Link
                  href="/account/profile"
                  className="text-xs font-semibold text-pine hover:underline"
                >
                  Edit profile
                </Link>
              </div>
              <dl className="mt-4 space-y-2 text-sm">
                <div>
                  <dt className="text-xs text-ink-muted">Full Name</dt>
                  <dd className="font-semibold text-ink">
                    {customerProfile.fullName}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Email</dt>
                  <dd className="text-ink-secondary">
                    {customerProfile.email}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Mobile</dt>
                  <dd className="font-mono text-ink-secondary">
                    {customerProfile.mobileNumber}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="rounded-3xl border border-linen bg-surface/65 p-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-ink">
                  <MapPin className="h-4 w-4 text-pine" aria-hidden="true" />
                  Default Address
                </h2>
                <Link
                  href="/account/addresses"
                  className="text-xs font-semibold text-pine hover:underline"
                >
                  Manage
                </Link>
              </div>

              {defaultAddress ? (
                <div className="mt-4 text-sm leading-relaxed text-ink-secondary">
                  <Badge variant="eco" className="mb-2">
                    {defaultAddress.label} · Default
                  </Badge>
                  <p className="font-medium text-ink">
                    {defaultAddress.houseDetails}, {defaultAddress.street}
                  </p>
                  <p>
                    {defaultAddress.city}, {defaultAddress.state} –{" "}
                    <span className="font-mono font-medium text-ink">
                      {defaultAddress.pinCode}
                    </span>
                  </p>
                </div>
              ) : (
                <div className="mt-4 text-sm text-ink-secondary">
                  <p>No saved delivery addresses yet.</p>
                  <Link
                    href="/account/addresses"
                    className="mt-2 inline-block text-xs font-semibold text-pine underline"
                  >
                    Add an address
                  </Link>
                </div>
              )}
            </section>
          </div>

          {/* Recent Demo Orders */}
          <section className="rounded-3xl border border-linen bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-linen pb-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-ink">
                  Recent Demo Orders
                </h2>
                <p className="text-xs text-ink-muted">
                  Simulated demo orders stored locally in your browser.
                </p>
              </div>
              <Link
                href="/account/orders"
                className="text-xs font-semibold text-pine hover:underline"
              >
                View all orders &rarr;
              </Link>
            </div>

            {recentOrders.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm font-medium text-ink">
                  No demo orders placed yet.
                </p>
                <p className="mt-1 text-xs text-ink-secondary">
                  Add goods to your cart and complete demo checkout to see
                  orders appear here.
                </p>
                <Link
                  href="/products"
                  className="mt-4 inline-flex h-9 items-center justify-center rounded-full bg-pine px-5 text-xs font-semibold text-white hover:bg-pine-hover"
                >
                  Explore Products
                </Link>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-linen">
                {recentOrders.map((order) => (
                  <li
                    key={order.orderReference}
                    className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-ink">
                          {order.orderReference}
                        </span>
                        <Badge variant="eco">{order.status}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-ink-muted">
                        {order.totals.itemCount}{" "}
                        {order.totals.itemCount === 1 ? "item" : "items"} ·{" "}
                        {order.paymentMethodLabel} ·{" "}
                        {new Intl.DateTimeFormat("en-US", {
                          dateStyle: "medium",
                        }).format(new Date(order.createdAt))}
                      </p>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="font-mono text-sm font-semibold text-ink">
                        {formatCurrencyFromCents(order.totals.payableTotalCents)}
                      </span>
                      <Link
                        href={`/account/orders/${order.orderReference}`}
                        className="inline-flex h-9 items-center justify-center rounded-full border border-linen bg-surface px-4 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted"
                      >
                        Details
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </AccountShell>
  );
}
