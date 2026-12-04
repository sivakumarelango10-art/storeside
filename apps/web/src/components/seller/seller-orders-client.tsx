"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Search, ShoppingBag } from "lucide-react";
import { useSeller } from "@/components/providers/seller-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SELLER_ORDER_STATUS_OPTIONS } from "@/data/seller";
import { formatCurrencyFromCents } from "@/lib/format";
import { getSellerOrderStatusBadgeVariant } from "@/lib/seller";
import type { SellerOrderStatus } from "@/types/seller";

export function SellerOrdersClient() {
  const { activeStore, activeStoreOrders } = useSeller();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<
    "all" | SellerOrderStatus
  >("all");

  const filteredOrders = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return activeStoreOrders.filter((order) => {
      if (statusFilter !== "all" && order.status !== statusFilter) {
        return false;
      }
      if (query.length > 0) {
        const matchesRef = order.orderReference.toLowerCase().includes(query);
        const matchesCustomer = order.customerName
          .toLowerCase()
          .includes(query);
        const matchesItem = order.sellerItems.some((item) =>
          item.name.toLowerCase().includes(query),
        );
        if (!matchesRef && !matchesCustomer && !matchesItem) {
          return false;
        }
      }
      return true;
    });
  }, [activeStoreOrders, searchQuery, statusFilter]);

  const hasFilters = searchQuery.trim().length > 0 || statusFilter !== "all";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-linen bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-pine">
            Fulfillment &amp; Orders
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-ink">
            {activeStore.name} Orders
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Showing only orders containing items owned by {activeStore.name}.
            Mixed-seller totals reflect your store&apos;s portion only.
          </p>
        </div>

        <Badge variant="neutral">Demo-Only Order Management</Badge>
      </div>

      {/* Filters */}
      <div className="rounded-3xl border border-linen bg-white p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-6">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <Input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search order #, customer, or item..."
              aria-label="Search seller orders"
              className="pl-10"
            />
          </div>

          <div className="md:col-span-4">
            <label htmlFor="seller-order-status-filter" className="sr-only">
              Filter by order status
            </label>
            <select
              id="seller-order-status-filter"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(
                  event.target.value as "all" | SellerOrderStatus,
                )
              }
              className="h-11 w-full rounded-xl border border-linen bg-white px-3.5 text-sm text-ink focus:border-pine focus:outline-none"
            >
              <option value="all">All order statuses</option>
              {SELLER_ORDER_STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 md:col-span-2 md:justify-end">
            <span className="text-xs font-medium text-ink-muted">
              {filteredOrders.length} order
              {filteredOrders.length === 1 ? "" : "s"}
            </span>
            {hasFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("all");
                }}
              >
                Clear
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Empty State */}
      {filteredOrders.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-linen bg-white p-10 text-center shadow-xs">
          <ShoppingBag className="mx-auto h-10 w-10 text-ink-muted" />
          <h2 className="mt-3 font-display text-lg font-semibold text-ink">
            {hasFilters
              ? "No matching orders found"
              : `No orders for ${activeStore.name} yet`}
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {hasFilters
              ? "Try clearing your search or status filter."
              : "Complete a customer checkout containing this store's products to see live demo orders appear here."}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Orders Table */}
          <div className="hidden overflow-hidden rounded-3xl border border-linen bg-white shadow-xs md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-linen bg-surface text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-5 py-3.5">Order Ref</th>
                    <th className="px-4 py-3.5">Customer</th>
                    <th className="px-4 py-3.5">Seller Items</th>
                    <th className="px-4 py-3.5">Seller Subtotal</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-5 py-3.5 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linen">
                  {filteredOrders.map((order) => (
                    <tr
                      key={order.orderReference}
                      className="transition-colors hover:bg-surface/40"
                    >
                      <td className="px-5 py-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/seller/orders/${order.orderReference}`}
                            className="font-mono text-sm font-semibold text-ink hover:text-pine hover:underline"
                          >
                            {order.orderReference}
                          </Link>
                          {order.isMixedSellerOrder && (
                            <Badge variant="neutral">Mixed-seller</Badge>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {new Date(order.createdAt).toLocaleDateString(
                            "en-US",
                            {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                              timeZone: "UTC",
                            },
                          )}
                        </p>
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-medium text-ink">
                          {order.customerName}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {order.customerEmail}
                        </p>
                      </td>
                      <td className="px-4 py-4 text-xs text-ink-secondary">
                        <p className="font-medium text-ink">
                          {order.sellerItemCount} unit
                          {order.sellerItemCount === 1 ? "" : "s"}
                        </p>
                        <p className="max-w-[220px] truncate text-ink-muted">
                          {order.sellerItems.map((item) => item.name).join(", ")}
                        </p>
                      </td>
                      <td className="px-4 py-4 font-mono text-sm font-semibold text-ink">
                        {formatCurrencyFromCents(order.sellerSubtotalCents)}
                      </td>
                      <td className="px-4 py-4">
                        <Badge
                          variant={getSellerOrderStatusBadgeVariant(
                            order.status,
                          )}
                        >
                          {order.status}
                        </Badge>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Link
                          href={`/seller/orders/${order.orderReference}`}
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-linen bg-white px-3.5 text-xs font-medium text-ink transition-colors hover:bg-surface"
                        >
                          View
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
            {filteredOrders.map((order) => (
              <div
                key={order.orderReference}
                className="rounded-2xl border border-linen bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Link
                      href={`/seller/orders/${order.orderReference}`}
                      className="font-mono text-sm font-semibold text-ink hover:underline"
                    >
                      {order.orderReference}
                    </Link>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {order.customerName} · {order.sellerItemCount} items
                    </p>
                  </div>
                  <Badge
                    variant={getSellerOrderStatusBadgeVariant(order.status)}
                  >
                    {order.status}
                  </Badge>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-linen pt-3">
                  <span className="font-mono text-sm font-semibold text-ink">
                    {formatCurrencyFromCents(order.sellerSubtotalCents)}
                  </span>
                  <Link
                    href={`/seller/orders/${order.orderReference}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-pine hover:underline"
                  >
                    Manage order
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
