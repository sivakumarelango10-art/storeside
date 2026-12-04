"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Search, ShoppingCart } from "lucide-react";
import { useAdmin } from "@/components/providers/admin-provider";
import { formatAdminDate } from "@/lib/admin";
import { formatCurrencyFromCents } from "@/lib/format";

export function AdminOrdersClient() {
  const { crossSellerOrders, sellers, globalSearchQuery } = useAdmin();

  const [searchQuery, setSearchQuery] = React.useState(globalSearchQuery);
  const [sellerFilter, setSellerFilter] = React.useState("all");
  const [statusFilter, setStatusFilter] = React.useState("all");

  const filteredOrders = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return crossSellerOrders.filter((entry) => {
      if (
        sellerFilter !== "all" &&
        !entry.sellersInvolved.includes(sellerFilter)
      ) {
        return false;
      }
      if (statusFilter !== "all" && entry.order.status !== statusFilter) {
        return false;
      }
      if (query.length > 0) {
        const matchesRef = entry.order.orderReference
          .toLowerCase()
          .includes(query);
        const matchesCustomer = entry.order.customer.fullName
          .toLowerCase()
          .includes(query);
        const matchesSeller = entry.sellersInvolved.some((s) =>
          s.toLowerCase().includes(query),
        );
        if (!matchesRef && !matchesCustomer && !matchesSeller) {
          return false;
        }
      }
      return true;
    });
  }, [crossSellerOrders, sellerFilter, statusFilter, searchQuery]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Cross-Seller Orders
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-zinc-950">
            Platform Orders ({crossSellerOrders.length})
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Unified view of demo checkout and sample marketplace orders.
            Clearly distinguished from real financial transactions.
          </p>
        </div>

        <span className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700">
          Demo Transactions Only
        </span>
      </div>

      {/* Filters */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search order #, customer, or seller..."
              aria-label="Search platform orders"
              className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-10 pr-4 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-4">
            <label htmlFor="admin-order-seller-filter" className="sr-only">
              Filter by seller
            </label>
            <select
              id="admin-order-seller-filter"
              value={sellerFilter}
              onChange={(e) => setSellerFilter(e.target.value)}
              className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3.5 text-sm text-zinc-900 focus:border-zinc-950 focus:outline-none"
            >
              <option value="all">All sellers involved</option>
              {sellers.map((s) => (
                <option key={s.store.slug} value={s.store.name}>
                  {s.store.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="admin-order-status-filter" className="sr-only">
              Filter by order status
            </label>
            <select
              id="admin-order-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3.5 text-sm text-zinc-900 focus:border-zinc-950 focus:outline-none"
            >
              <option value="all">All demo statuses</option>
              <option value="Demo Confirmed">Demo Confirmed</option>
              <option value="Demo Packing">Demo Packing</option>
              <option value="Demo Delivered">Demo Delivered</option>
            </select>
          </div>
        </div>
      </div>

      {filteredOrders.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-zinc-300 bg-white p-10 text-center">
          <ShoppingCart className="mx-auto h-10 w-10 text-zinc-400" />
          <p className="mt-3 font-display text-lg font-semibold text-zinc-950">
            No matching demo orders
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Adjust your search or seller filter.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-3.5">Order Ref</th>
                  <th className="px-3 py-3.5">Customer</th>
                  <th className="px-3 py-3.5">Sellers Involved</th>
                  <th className="px-3 py-3.5">Items</th>
                  <th className="px-3 py-3.5">Payment</th>
                  <th className="px-3 py-3.5">Demo Total</th>
                  <th className="px-3 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filteredOrders.map((entry) => (
                  <tr
                    key={entry.order.orderReference}
                    className="hover:bg-zinc-50/70"
                  >
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <Link
                        href={`/admin/orders/${entry.order.orderReference}`}
                        className="font-mono text-xs font-semibold text-zinc-950 hover:underline"
                      >
                        {entry.order.orderReference}
                      </Link>
                      <p className="text-[11px] text-zinc-500">
                        {formatAdminDate(entry.order.createdAt)}
                      </p>
                    </td>
                    <td className="px-3 py-3.5">
                      <p className="text-xs font-medium text-zinc-950">
                        {entry.order.customer.fullName}
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {entry.order.customer.email}
                      </p>
                    </td>
                    <td className="px-3 py-3.5 text-xs text-zinc-700">
                      <p className="max-w-[180px] truncate">
                        {entry.sellersInvolved.join(", ")}
                      </p>
                      {entry.sellersInvolved.length > 1 && (
                        <span className="mt-0.5 inline-block rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700">
                          Multi-seller ({entry.sellersInvolved.length})
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3.5 font-mono text-xs text-zinc-800">
                      {entry.totalUnits} units
                    </td>
                    <td className="whitespace-nowrap px-3 py-3.5 text-xs text-zinc-600">
                      {entry.order.paymentMethodLabel}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3.5 font-mono text-xs font-semibold text-zinc-950">
                      {formatCurrencyFromCents(
                        entry.order.totals.payableTotalCents,
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3.5">
                      <span className="inline-flex rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-800">
                        {entry.order.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right">
                      <Link
                        href={`/admin/orders/${entry.order.orderReference}`}
                        className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-900 hover:bg-zinc-100"
                      >
                        View
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
