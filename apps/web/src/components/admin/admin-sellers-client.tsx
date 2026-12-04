"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  CheckCircle2,
  ExternalLink,
  Search,
  ShieldAlert,
  Store,
} from "lucide-react";
import { useAdmin } from "@/components/providers/admin-provider";
import { formatCurrencyFromCents } from "@/lib/format";
import type { AdminSellerRecord, AdminSellerStatus } from "@/types/admin";

function getSellerStatusPillClass(status: AdminSellerStatus): string {
  switch (status) {
    case "Demo Active":
      return "bg-zinc-950 text-white";
    case "Demo Pending":
      return "border border-zinc-300 bg-zinc-100 text-zinc-800";
    case "Demo Suspended":
      return "border border-zinc-300 bg-white text-zinc-600 line-through";
  }
}

export function AdminSellersClient() {
  const { sellers, setSellerDemoStatus } = useAdmin();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<
    "all" | AdminSellerStatus
  >("all");
  const [selectedSlug, setSelectedSlug] = React.useState<string>(
    sellers[0]?.store.slug ?? "",
  );
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const filteredSellers = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return sellers.filter((entry) => {
      if (statusFilter !== "all" && entry.status !== statusFilter) {
        return false;
      }
      if (query.length > 0) {
        const matchesName = entry.store.name.toLowerCase().includes(query);
        const matchesCat = entry.store.categoryLabel
          .toLowerCase()
          .includes(query);
        const matchesLoc = entry.store.location.toLowerCase().includes(query);
        if (!matchesName && !matchesCat && !matchesLoc) {
          return false;
        }
      }
      return true;
    });
  }, [sellers, searchQuery, statusFilter]);

  const selectedSeller: AdminSellerRecord | undefined = React.useMemo(
    () =>
      sellers.find((entry) => entry.store.slug === selectedSlug) ??
      filteredSellers[0],
    [sellers, selectedSlug, filteredSellers],
  );

  const handleStatusUpdate = (
    seller: AdminSellerRecord,
    nextStatus: AdminSellerStatus,
  ) => {
    setSellerDemoStatus(seller.store.slug, seller.store.name, nextStatus);
    setFeedback(
      `Updated "${seller.store.name}" demo status to "${nextStatus}" locally.`,
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Seller Directory
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-zinc-950">
            Independent Sellers ({sellers.length})
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Derived from `DEMO_STORES`. Demo approval and suspension controls
            update local preview state only — no real verification occurs.
          </p>
        </div>

        <span className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700">
          Demo Controls Only
        </span>
      </div>

      {feedback && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-zinc-950 px-4 py-3 text-xs text-white">
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Status Filters */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-7">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search sellers by name, category, or location..."
              aria-label="Search sellers"
              className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-10 pr-4 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="admin-seller-status-filter" className="sr-only">
              Filter by seller status
            </label>
            <select
              id="admin-seller-status-filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | AdminSellerStatus)
              }
              className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3.5 text-sm text-zinc-900 focus:border-zinc-950 focus:outline-none"
            >
              <option value="all">All statuses</option>
              <option value="Demo Active">Demo Active</option>
              <option value="Demo Pending">Demo Pending</option>
              <option value="Demo Suspended">Demo Suspended</option>
            </select>
          </div>

          <div className="flex items-center justify-end md:col-span-2">
            {(searchQuery || statusFilter !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("all");
                }}
                className="text-xs font-medium text-zinc-700 underline"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Directory List */}
        <div className="xl:col-span-2">
          {filteredSellers.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-zinc-300 bg-white p-10 text-center">
              <Store className="mx-auto h-10 w-10 text-zinc-400" />
              <p className="mt-3 font-display text-lg font-semibold text-zinc-950">
                No matching sellers found
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Adjust your search or status filter.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="px-4 py-3.5">Seller</th>
                      <th className="px-3 py-3.5">Category</th>
                      <th className="px-3 py-3.5">SKUs</th>
                      <th className="px-3 py-3.5">Demo Value</th>
                      <th className="px-3 py-3.5">Status</th>
                      <th className="px-4 py-3.5 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {filteredSellers.map((entry) => {
                      const isSelected =
                        selectedSeller?.store.slug === entry.store.slug;
                      return (
                        <tr
                          key={entry.store.slug}
                          className={
                            isSelected ? "bg-zinc-50" : "hover:bg-zinc-50/70"
                          }
                        >
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                              <Image
                                src={entry.store.logo}
                                alt={entry.store.logoAlt}
                                width={40}
                                height={40}
                                className="h-10 w-10 shrink-0 rounded-xl border border-zinc-200 object-cover"
                              />
                              <div className="min-w-0">
                                <p className="truncate font-medium text-zinc-950">
                                  {entry.store.name}
                                </p>
                                <p className="truncate text-xs text-zinc-500">
                                  {entry.store.location}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5 text-xs text-zinc-600">
                            {entry.store.categoryLabel}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5 font-mono text-xs text-zinc-800">
                            {entry.productCount}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5 font-mono text-xs font-semibold text-zinc-950">
                            {formatCurrencyFromCents(entry.demoRevenueCents)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ${getSellerStatusPillClass(entry.status)}`}
                            >
                              {entry.status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedSlug(entry.store.slug)}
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

        {/* Seller Details & Demo Moderation Panel */}
        <aside className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
          {selectedSeller ? (
            <div className="space-y-5">
              <div className="flex items-start gap-3 border-b border-zinc-100 pb-4">
                <Image
                  src={selectedSeller.store.logo}
                  alt={selectedSeller.store.logoAlt}
                  width={48}
                  height={48}
                  className="h-12 w-12 shrink-0 rounded-2xl border border-zinc-200 object-cover"
                />
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-lg font-semibold text-zinc-950">
                    {selectedSeller.store.name}
                  </h2>
                  <p className="text-xs text-zinc-500">
                    {selectedSeller.store.handle} ·{" "}
                    {selectedSeller.store.location}
                  </p>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-zinc-600">
                {selectedSeller.store.description}
              </p>

              <div className="grid grid-cols-2 gap-3 rounded-2xl bg-zinc-50 p-3.5 text-xs">
                <div>
                  <p className="text-zinc-500">Catalog SKUs</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-950">
                    {selectedSeller.productCount}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Demo Orders</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-950">
                    {selectedSeller.demoOrderCount}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Founded</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-950">
                    {selectedSeller.store.foundedYear}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Demo Value</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-950">
                    {formatCurrencyFromCents(selectedSeller.demoRevenueCents)}
                  </p>
                </div>
              </div>

              <div className="space-y-2 border-t border-zinc-100 pt-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Demo Status Controls
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleStatusUpdate(selectedSeller, "Demo Active")
                    }
                    className="rounded-full bg-zinc-950 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
                  >
                    Approve (Demo)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleStatusUpdate(selectedSeller, "Demo Pending")
                    }
                    className="rounded-full border border-zinc-200 bg-zinc-50 px-3.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
                  >
                    Mark Pending
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleStatusUpdate(selectedSeller, "Demo Suspended")
                    }
                    className="rounded-full border border-zinc-300 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
                  >
                    Suspend (Demo)
                  </button>
                </div>
                <p className="flex items-start gap-1.5 pt-1 text-[11px] text-zinc-500">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Frontend preview only. Does not verify or enforce real
                    seller permissions.
                  </span>
                </p>
              </div>

              <div className="border-t border-zinc-100 pt-4">
                <Link
                  href={`/store/${selectedSeller.store.slug}`}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border border-zinc-200 bg-white text-xs font-medium text-zinc-950 hover:bg-zinc-50"
                >
                  <span>Open Storefront Preview</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ) : (
            <p className="text-sm text-zinc-500">
              Select a seller to inspect details.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
