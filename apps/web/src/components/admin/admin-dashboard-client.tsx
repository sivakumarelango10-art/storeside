"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  DollarSign,
  Package,
  ShoppingCart,
  Store,
  UserCheck,
  Users,
} from "lucide-react";
import { useAdmin } from "@/components/providers/admin-provider";
import { AdminPlatformCharts } from "@/components/admin/admin-charts";
import {
  formatAdminNumber,
  formatAdminTimestamp,
  getPlatformTrendSeries,
} from "@/lib/admin";
import { formatCurrencyFromCents } from "@/lib/format";

export function AdminDashboardClient() {
  const {
    overview,
    sellers,
    crossSellerOrders,
    activityLogs,
    categories,
    categoryProductCounts,
  } = useAdmin();

  const trendSeries = React.useMemo(
    () => getPlatformTrendSeries(overview),
    [overview],
  );

  const topSellers = React.useMemo(
    () =>
      [...sellers]
        .sort((a, b) => b.demoRevenueCents - a.demoRevenueCents)
        .slice(0, 4),
    [sellers],
  );

  const recentOrders = React.useMemo(
    () => crossSellerOrders.slice(0, 4),
    [crossSellerOrders],
  );

  const recentActivity = React.useMemo(
    () => activityLogs.slice(0, 5),
    [activityLogs],
  );

  const totalCategoryProducts = React.useMemo(
    () =>
      Math.max(
        1,
        Object.values(categoryProductCounts).reduce((sum, count) => sum + count, 0),
      ),
    [categoryProductCounts],
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Platform Overview
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-zinc-950 sm:text-3xl">
            StoreSide Administration
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Aggregated demo marketplace metrics across independent storefronts,
            customers, catalog SKUs, and sample orders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/sellers"
            className="inline-flex h-10 items-center rounded-full bg-zinc-950 px-5 text-xs font-medium text-white hover:bg-zinc-800 sm:text-sm"
          >
            Manage Sellers
          </Link>
          <Link
            href="/admin/orders"
            className="inline-flex h-10 items-center rounded-full border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-900 hover:bg-zinc-50 sm:text-sm"
          >
            View All Orders
          </Link>
        </div>
      </div>

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500">
              Total Sellers
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-900">
              <Store className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-display text-2xl font-semibold text-zinc-950">
            {formatAdminNumber(overview.totalSellers)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Demo storefronts in `DEMO_STORES`
          </p>
        </div>

        <div className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500">
              Active Sellers
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-zinc-950 text-white">
              <UserCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-display text-2xl font-semibold text-zinc-950">
            {formatAdminNumber(overview.activeSellers)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Demo Active storefront status
          </p>
        </div>

        <div className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500">
              Total Customers
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-900">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-display text-2xl font-semibold text-zinc-950">
            {formatAdminNumber(overview.totalCustomers)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Demo account &amp; checkout buyers
          </p>
        </div>

        <div className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500">
              Total Products
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-900">
              <Package className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-display text-2xl font-semibold text-zinc-950">
            {formatAdminNumber(overview.totalProducts)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Shared catalog SKUs across stores
          </p>
        </div>

        <div className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500">
              Total Orders
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-900">
              <ShoppingCart className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-display text-2xl font-semibold text-zinc-950">
            {formatAdminNumber(overview.totalOrders)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Demo orders (non-financial preview)
          </p>
        </div>

        <div className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500">
              Gross Demo Order Value
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-zinc-950 text-white">
              <DollarSign className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-display text-2xl font-semibold text-zinc-950">
            {formatCurrencyFromCents(overview.grossDemoOrderValueCents)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Demo figure only — not real revenue
          </p>
        </div>
      </div>

      {/* 3 Sample Analytics Charts */}
      <AdminPlatformCharts series={trendSeries} />

      {/* Middle Row: Top Sellers + Category Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Top Sellers */}
        <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-zinc-950">
                Top Sellers
              </h2>
              <p className="text-xs text-zinc-500">
                Ranked by demo order subtotal across shared catalog
              </p>
            </div>
            <Link
              href="/admin/sellers"
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-900 hover:underline"
            >
              All sellers
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-4 divide-y divide-zinc-100">
            {topSellers.map((seller) => (
              <div
                key={seller.store.slug}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-zinc-950">
                    {seller.store.name}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {seller.store.categoryLabel} · {seller.productCount} SKUs ·{" "}
                    {seller.demoOrderCount} demo orders
                  </p>
                </div>
                <span className="font-mono text-sm font-semibold text-zinc-950">
                  {formatCurrencyFromCents(seller.demoRevenueCents)}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Product Category Breakdown */}
        <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-zinc-950">
                Product Category Breakdown
              </h2>
              <p className="text-xs text-zinc-500">
                Distribution of catalog SKUs by marketplace category
              </p>
            </div>
            <Link
              href="/admin/categories"
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-900 hover:underline"
            >
              Categories
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-4 space-y-3">
            {categories.slice(0, 6).map((cat) => {
              const count = categoryProductCounts[cat.slug] ?? 0;
              const pct = Math.round((count / totalCategoryProducts) * 100);
              return (
                <div key={cat.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-900">
                      {cat.name}
                    </span>
                    <span className="font-mono text-zinc-600">
                      {count} SKUs ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100">
                    <div
                      className="h-full rounded-full bg-zinc-950"
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Bottom Row: Recent Orders + Recent Platform Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recent Orders */}
        <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-zinc-950">
                Recent Demo Orders
              </h2>
              <p className="text-xs text-zinc-500">
                Cross-seller demo checkout activity
              </p>
            </div>
            <Link
              href="/admin/orders"
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-900 hover:underline"
            >
              All orders
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-4 divide-y divide-zinc-100">
            {recentOrders.map((entry) => (
              <div
                key={entry.order.orderReference}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <Link
                    href={`/admin/orders/${entry.order.orderReference}`}
                    className="font-mono text-sm font-semibold text-zinc-950 hover:underline"
                  >
                    {entry.order.orderReference}
                  </Link>
                  <p className="truncate text-xs text-zinc-500">
                    {entry.order.customer.fullName} ·{" "}
                    {entry.sellersInvolved.join(", ")}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-sm font-semibold text-zinc-950">
                    {formatCurrencyFromCents(
                      entry.order.totals.payableTotalCents,
                    )}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    {entry.order.status}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Recent Platform Activity */}
        <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-zinc-900" />
              <h2 className="font-display text-lg font-semibold text-zinc-950">
                Recent Platform Activity
              </h2>
            </div>
            <Link
              href="/admin/activity"
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-900 hover:underline"
            >
              Activity logs
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-4 divide-y divide-zinc-100">
            {recentActivity.map((event) => (
              <div key={event.id} className="py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-700">
                    {event.eventType}
                  </span>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {formatAdminTimestamp(event.timestamp)} UTC
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-zinc-700">
                  {event.description}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
