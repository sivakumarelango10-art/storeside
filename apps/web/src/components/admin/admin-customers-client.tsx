"use client";

import * as React from "react";
import Link from "next/link";
import { Mail, MapPin, Phone, Search, Users } from "lucide-react";
import { useAdmin } from "@/components/providers/admin-provider";
import { formatAdminDate } from "@/lib/admin";
import { formatCurrencyFromCents } from "@/lib/format";
import type { AdminCustomerRecord } from "@/types/admin";

type CustomerFilter = "all" | "with_orders" | "primary_demo";

export function AdminCustomersClient() {
  const { customers } = useAdmin();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [filterMode, setFilterMode] = React.useState<CustomerFilter>("all");
  const [selectedId, setSelectedId] = React.useState<string>(
    customers[0]?.id ?? "",
  );

  const filteredCustomers = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return customers.filter((customer) => {
      if (filterMode === "with_orders" && customer.orderCount === 0) {
        return false;
      }
      if (filterMode === "primary_demo" && !customer.isPrimaryDemoAccount) {
        return false;
      }
      if (query.length > 0) {
        const matchesName = customer.fullName.toLowerCase().includes(query);
        const matchesEmail = customer.email.toLowerCase().includes(query);
        const matchesLocation = customer.locationSummary
          .toLowerCase()
          .includes(query);
        if (!matchesName && !matchesEmail && !matchesLocation) {
          return false;
        }
      }
      return true;
    });
  }, [customers, filterMode, searchQuery]);

  const selectedCustomer: AdminCustomerRecord | undefined = React.useMemo(
    () =>
      customers.find((c) => c.id === selectedId) ?? filteredCustomers[0],
    [customers, selectedId, filteredCustomers],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Customer Directory
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-zinc-950">
            Demo Customers ({customers.length})
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Derived strictly from existing demo profile and demo checkout order
            records. No real customer PII is stored.
          </p>
        </div>

        <span className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700">
          Demo Records Only
        </span>
      </div>

      {/* Filters */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-7">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customers by name, email, or city..."
              aria-label="Search customers"
              className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-10 pr-4 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="admin-customer-filter" className="sr-only">
              Filter customers
            </label>
            <select
              id="admin-customer-filter"
              value={filterMode}
              onChange={(e) =>
                setFilterMode(e.target.value as CustomerFilter)
              }
              className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3.5 text-sm text-zinc-900 focus:border-zinc-950 focus:outline-none"
            >
              <option value="all">All demo customers</option>
              <option value="with_orders">With demo orders</option>
              <option value="primary_demo">Primary demo account</option>
            </select>
          </div>

          <div className="flex items-center justify-end md:col-span-2">
            {(searchQuery || filterMode !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setFilterMode("all");
                }}
                className="text-xs font-medium text-zinc-700 underline"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          {filteredCustomers.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-zinc-300 bg-white p-10 text-center">
              <Users className="mx-auto h-10 w-10 text-zinc-400" />
              <p className="mt-3 font-display text-lg font-semibold text-zinc-950">
                No matching demo customers
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Try clearing your search or filter.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="px-4 py-3.5">Customer</th>
                      <th className="px-3 py-3.5">Location</th>
                      <th className="px-3 py-3.5">Orders</th>
                      <th className="px-3 py-3.5">Demo Value</th>
                      <th className="px-4 py-3.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {filteredCustomers.map((customer) => {
                      const isSelected = selectedCustomer?.id === customer.id;
                      return (
                        <tr
                          key={customer.id}
                          className={
                            isSelected ? "bg-zinc-50" : "hover:bg-zinc-50/70"
                          }
                        >
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2">
                              <p className="font-medium text-zinc-950">
                                {customer.fullName}
                              </p>
                              {customer.isPrimaryDemoAccount && (
                                <span className="rounded-full bg-zinc-950 px-2 py-0.5 text-[10px] font-medium text-white">
                                  Demo Account
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-zinc-500">
                              {customer.email}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5 text-xs text-zinc-600">
                            {customer.locationSummary}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5 font-mono text-xs text-zinc-900">
                            {customer.orderCount}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5 font-mono text-xs font-semibold text-zinc-950">
                            {formatCurrencyFromCents(customer.totalSpentCents)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedId(customer.id)}
                              className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-900 hover:bg-zinc-100"
                            >
                              Details
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Customer Details Sidebar */}
        <aside className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
          {selectedCustomer ? (
            <div className="space-y-5">
              <div className="border-b border-zinc-100 pb-4">
                <h2 className="font-display text-lg font-semibold text-zinc-950">
                  {selectedCustomer.fullName}
                </h2>
                <p className="text-xs text-zinc-500">
                  Demo customer profile summary
                </p>
              </div>

              <div className="space-y-2.5 text-xs text-zinc-700">
                <p className="flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5 text-zinc-400" />
                  <span>{selectedCustomer.email}</span>
                </p>
                <p className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5 text-zinc-400" />
                  <span>{selectedCustomer.mobileNumber}</span>
                </p>
                <p className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 text-zinc-400" />
                  <span>{selectedCustomer.locationSummary}</span>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-2xl bg-zinc-50 p-3.5 text-xs">
                <div>
                  <p className="text-zinc-500">Order Count</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-950">
                    {selectedCustomer.orderCount}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Demo Order Value</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-950">
                    {formatCurrencyFromCents(selectedCustomer.totalSpentCents)}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Recent Demo Orders
                </p>
                {selectedCustomer.recentOrders.length === 0 ? (
                  <p className="mt-2 text-xs text-zinc-500">
                    No demo orders recorded yet.
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {selectedCustomer.recentOrders.slice(0, 4).map((order) => (
                      <Link
                        key={order.orderReference}
                        href={`/admin/orders/${order.orderReference}`}
                        className="flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5 text-xs hover:bg-zinc-100"
                      >
                        <div>
                          <p className="font-mono font-semibold text-zinc-950">
                            {order.orderReference}
                          </p>
                          <p className="text-[11px] text-zinc-500">
                            {formatAdminDate(order.createdAt)} · {order.status}
                          </p>
                        </div>
                        <span className="font-mono font-semibold text-zinc-950">
                          {formatCurrencyFromCents(
                            order.totals.payableTotalCents,
                          )}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="text-sm text-zinc-500">
              Select a customer to view details.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
