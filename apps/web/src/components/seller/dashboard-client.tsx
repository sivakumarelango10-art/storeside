"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  DollarSign,
  Package,
  Plus,
  ShoppingBag,
  Users,
} from "lucide-react";
import { useSeller } from "@/components/providers/seller-provider";
import { AnalyticsCharts } from "@/components/seller/analytics-charts";
import { Badge } from "@/components/ui/badge";
import {
  getSampleAnalyticsSeriesForStore,
  LOW_STOCK_THRESHOLD,
} from "@/data/seller";
import { formatCurrencyFromCents } from "@/lib/format";
import {
  computeSellerDashboardAnalytics,
  getSellerOrderStatusBadgeVariant,
  getStockLevelBadge,
} from "@/lib/seller";

export function SellerDashboardClient() {
  const { activeStore, activeStoreProducts, activeStoreOrders } = useSeller();

  const summary = React.useMemo(
    () =>
      computeSellerDashboardAnalytics(activeStoreProducts, activeStoreOrders),
    [activeStoreProducts, activeStoreOrders],
  );

  const analyticsSeries = React.useMemo(
    () =>
      getSampleAnalyticsSeriesForStore(
        activeStore.slug,
        summary.totalRevenueCents,
        summary.totalOrdersCount,
      ),
    [activeStore.slug, summary.totalRevenueCents, summary.totalOrdersCount],
  );

  const bestSellingProducts = React.useMemo(() => {
    const unitsByProduct = new Map<string, number>();
    const revenueByProduct = new Map<string, number>();

    for (const order of activeStoreOrders) {
      if (order.status === "Cancelled") {
        continue;
      }
      for (const item of order.sellerItems) {
        unitsByProduct.set(
          item.productId,
          (unitsByProduct.get(item.productId) ?? 0) + item.quantity,
        );
        revenueByProduct.set(
          item.productId,
          (revenueByProduct.get(item.productId) ?? 0) + item.lineTotalCents,
        );
      }
    }

    return [...activeStoreProducts]
      .sort((a, b) => {
        const aUnits = unitsByProduct.get(a.id) ?? 0;
        const bUnits = unitsByProduct.get(b.id) ?? 0;
        if (bUnits !== aUnits) {
          return bUnits - aUnits;
        }
        return b.popularityScore - a.popularityScore;
      })
      .slice(0, 4)
      .map((product) => ({
        product,
        unitsSold: unitsByProduct.get(product.id) ?? 0,
        revenueCents: revenueByProduct.get(product.id) ?? 0,
      }));
  }, [activeStoreOrders, activeStoreProducts]);

  const lowStockProducts = React.useMemo(
    () =>
      activeStoreProducts
        .filter((product) => product.stockCount <= LOW_STOCK_THRESHOLD)
        .sort((a, b) => a.stockCount - b.stockCount)
        .slice(0, 5),
    [activeStoreProducts],
  );

  const recentOrders = React.useMemo(
    () => activeStoreOrders.slice(0, 4),
    [activeStoreOrders],
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-linen bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-pine">
            Store Overview
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-ink sm:text-3xl">
            {activeStore.name} Dashboard
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Track demo orders, catalog health, and sample studio analytics in
            one place.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/seller/products/new"
            className="inline-flex h-10 items-center gap-2 rounded-full bg-pine px-5 text-sm font-medium text-white transition-colors hover:bg-pine-hover"
          >
            <Plus className="h-4 w-4" />
            Add Product
          </Link>
          <Link
            href={`/store/${activeStore.slug}`}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-linen bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-muted"
          >
            View Live Storefront
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-3xl border border-linen bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted">
              Total Revenue
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-surface-sage text-pine">
              <DollarSign className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-display text-2xl font-semibold text-ink">
            {formatCurrencyFromCents(summary.totalRevenueCents)}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            From {summary.totalOrdersCount} seller-scoped demo orders
          </p>
        </div>

        <div className="rounded-3xl border border-linen bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted">
              Total Orders
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-surface text-ink">
              <ShoppingBag className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-display text-2xl font-semibold text-ink">
            {summary.totalOrdersCount}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            Includes checkout & sample orders
          </p>
        </div>

        <div className="rounded-3xl border border-linen bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted">
              Total Products
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-surface text-ink">
              <Package className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-display text-2xl font-semibold text-ink">
            {summary.totalProductsCount}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {summary.publishedProductsCount} published ·{" "}
            {summary.totalProductsCount - summary.publishedProductsCount} draft
          </p>
        </div>

        <div className="rounded-3xl border border-linen bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted">
              Total Customers
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-surface text-ink">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-display text-2xl font-semibold text-ink">
            {summary.totalCustomersCount}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            Unique buyers in demo order history
          </p>
        </div>
      </div>

      {/* Responsive Sample Analytics Charts */}
      <AnalyticsCharts series={analyticsSeries} />

      {/* Operational Panels */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Recent Orders */}
        <section className="rounded-3xl border border-linen bg-white p-5 shadow-xs sm:p-6 xl:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">
                Recent Orders
              </h2>
              <p className="text-xs text-ink-muted">
                Filtered strictly to items owned by {activeStore.name}
              </p>
            </div>
            <Link
              href="/seller/orders"
              className="inline-flex items-center gap-1 text-xs font-medium text-pine hover:underline"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {recentOrders.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-linen bg-surface p-6 text-center">
              <p className="text-sm font-medium text-ink">
                No orders for {activeStore.name} yet
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                Place a customer checkout order containing this store&apos;s
                items to see it appear here.
              </p>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-linen">
              {recentOrders.map((order) => (
                <div
                  key={order.orderReference}
                  className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/seller/orders/${order.orderReference}`}
                        className="font-mono text-sm font-semibold text-ink hover:text-pine hover:underline"
                      >
                        {order.orderReference}
                      </Link>
                      <Badge
                        variant={getSellerOrderStatusBadgeVariant(order.status)}
                      >
                        {order.status}
                      </Badge>
                      {order.isMixedSellerOrder && (
                        <Badge variant="neutral">Mixed-seller</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {order.customerName} · {order.sellerItemCount} item
                      {order.sellerItemCount === 1 ? "" : "s"}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-semibold text-ink">
                      {formatCurrencyFromCents(order.sellerSubtotalCents)}
                    </span>
                    <Link
                      href={`/seller/orders/${order.orderReference}`}
                      className="rounded-full border border-linen px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-surface"
                    >
                      Manage
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Low Stock Alert Panel */}
        <section className="rounded-3xl border border-linen bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-warm" />
              <h2 className="font-display text-lg font-semibold text-ink">
                Low-Stock Watch
              </h2>
            </div>
            <Link
              href="/seller/inventory"
              className="inline-flex items-center gap-1 text-xs font-medium text-pine hover:underline"
            >
              Inventory
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            SKUs at or below {LOW_STOCK_THRESHOLD} available units
          </p>

          {lowStockProducts.length === 0 ? (
            <div className="mt-6 rounded-2xl bg-surface-sage/70 p-4 text-xs text-pine">
              All {activeStoreProducts.length} SKUs have healthy stock above{" "}
              {LOW_STOCK_THRESHOLD} units.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {lowStockProducts.map((product) => {
                const stockBadge = getStockLevelBadge(product.stockCount);
                return (
                  <div
                    key={product.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-linen bg-surface/60 p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">
                        {product.name}
                      </p>
                      <p className="font-mono text-[11px] text-ink-muted">
                        {product.sku}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <Badge variant={stockBadge.variant}>
                        {product.stockCount} left
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Best-Selling Products */}
      <section className="rounded-3xl border border-linen bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-ink">
              Best-Selling Products
            </h2>
            <p className="text-xs text-ink-muted">
              Ranked by demo order units and catalog popularity score
            </p>
          </div>
          <Link
            href="/seller/products"
            className="inline-flex items-center gap-1 text-xs font-medium text-pine hover:underline"
          >
            All products
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {bestSellingProducts.map(({ product, unitsSold, revenueCents }) => (
            <div
              key={product.id}
              className="flex flex-col justify-between rounded-2xl border border-linen bg-surface/50 p-4"
            >
              <div>
                <div className="flex items-center gap-3">
                  <Image
                    src={product.imageSrc}
                    alt={product.imageAlt}
                    width={48}
                    height={48}
                    unoptimized={!product.imageSrc.startsWith("/")}
                    className="h-12 w-12 shrink-0 rounded-xl border border-linen object-cover"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {product.name}
                    </p>
                    <p className="font-mono text-[11px] text-ink-muted">
                      {product.sku}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-ink-secondary">
                  <span>{unitsSold} demo units sold</span>
                  <span className="font-mono font-semibold text-ink">
                    {formatCurrencyFromCents(
                      revenueCents > 0 ? revenueCents : product.priceCents,
                    )}
                  </span>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-linen pt-3 text-xs">
                <Badge
                  variant={product.status === "published" ? "eco" : "neutral"}
                >
                  {product.status === "published" ? "Published" : "Draft"}
                </Badge>
                <Link
                  href={`/seller/products/${product.id}/edit`}
                  className="font-medium text-pine hover:underline"
                >
                  Edit SKU
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
