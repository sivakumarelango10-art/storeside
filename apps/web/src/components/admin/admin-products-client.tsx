"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  CheckCircle2,
  ExternalLink,
  Flag,
  History,
  Package,
  Search,
  Trash2,
} from "lucide-react";
import { useAdmin } from "@/components/providers/admin-provider";
import { SELLER_CATEGORY_OPTIONS } from "@/data/seller";
import { formatAdminTimestamp } from "@/lib/admin";
import { formatCurrencyFromCents } from "@/lib/format";
import type { AdminModerationStatus, AdminProductView } from "@/types/admin";

function getModerationBadgeClass(status: AdminModerationStatus): string {
  switch (status) {
    case "Clear":
      return "border border-zinc-200 bg-zinc-50 text-zinc-700";
    case "Flagged":
      return "bg-zinc-950 text-white";
    case "Hidden (Demo)":
      return "border border-zinc-300 bg-zinc-200 text-zinc-900";
  }
}

export function AdminProductsClient() {
  const {
    products,
    sellers,
    moderationHistory,
    moderateProduct,
    clearModerationHistory,
    globalSearchQuery,
  } = useAdmin();

  const [searchQuery, setSearchQuery] = React.useState(globalSearchQuery);
  const [sellerFilter, setSellerFilter] = React.useState("all");
  const [categoryFilter, setCategoryFilter] = React.useState("all");
  const [statusFilter, setStatusFilter] = React.useState<
    "all" | "published" | "draft"
  >("all");
  const [selectedProductId, setSelectedProductId] = React.useState<string>(
    products[0]?.product.id ?? "",
  );
  const [moderationReason, setModerationReason] = React.useState(
    "Material claim check",
  );
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const filteredProducts = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return products.filter((entry) => {
      if (sellerFilter !== "all" && entry.product.storeName !== sellerFilter) {
        return false;
      }
      if (
        categoryFilter !== "all" &&
        entry.product.category !== categoryFilter
      ) {
        return false;
      }
      if (statusFilter !== "all" && entry.listingStatus !== statusFilter) {
        return false;
      }
      if (query.length > 0) {
        const matchesName = entry.product.name.toLowerCase().includes(query);
        const matchesStore = entry.product.storeName
          .toLowerCase()
          .includes(query);
        if (!matchesName && !matchesStore) {
          return false;
        }
      }
      return true;
    });
  }, [products, sellerFilter, categoryFilter, statusFilter, searchQuery]);

  const selectedEntry: AdminProductView | undefined = React.useMemo(
    () =>
      products.find((item) => item.product.id === selectedProductId) ??
      filteredProducts[0],
    [products, selectedProductId, filteredProducts],
  );

  const handleModerate = (
    entry: AdminProductView,
    nextStatus: AdminModerationStatus,
  ) => {
    moderateProduct(
      entry.product.id,
      entry.product.name,
      nextStatus,
      moderationReason,
    );
    setFeedback(
      `Applied "${nextStatus}" demo moderation override to "${entry.product.name}". Public catalog source remains untouched.`,
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Catalog Moderation
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-zinc-950">
            Platform Products ({products.length})
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Review products across all independent sellers. Moderation actions
            store separate demo overrides without mutating `CATALOG_PRODUCTS`.
          </p>
        </div>

        <span className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700">
          Demo Moderation Only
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

      {/* Search & Filters */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search product or seller..."
              aria-label="Search platform products"
              className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-10 pr-4 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="admin-product-seller-filter" className="sr-only">
              Filter by seller
            </label>
            <select
              id="admin-product-seller-filter"
              value={sellerFilter}
              onChange={(e) => setSellerFilter(e.target.value)}
              className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:border-zinc-950 focus:outline-none"
            >
              <option value="all">All sellers</option>
              {sellers.map((s) => (
                <option key={s.store.slug} value={s.store.name}>
                  {s.store.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="admin-product-category-filter" className="sr-only">
              Filter by category
            </label>
            <select
              id="admin-product-category-filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:border-zinc-950 focus:outline-none"
            >
              <option value="all">All categories</option>
              {SELLER_CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="admin-product-status-filter" className="sr-only">
              Filter by listing status
            </label>
            <select
              id="admin-product-status-filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as "all" | "published" | "draft",
                )
              }
              className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:border-zinc-950 focus:outline-none"
            >
              <option value="all">All states</option>
              <option value="published">Published</option>
              <option value="draft">Draft (Hidden)</option>
            </select>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Product Table */}
        <div className="xl:col-span-2">
          {filteredProducts.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-zinc-300 bg-white p-10 text-center">
              <Package className="mx-auto h-10 w-10 text-zinc-400" />
              <p className="mt-3 font-display text-lg font-semibold text-zinc-950">
                No matching products
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Reset filters to view all platform products.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="px-4 py-3.5">Product</th>
                      <th className="px-3 py-3.5">Seller</th>
                      <th className="px-3 py-3.5">Price</th>
                      <th className="px-3 py-3.5">Moderation</th>
                      <th className="px-4 py-3.5 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {filteredProducts.map((entry) => {
                      const isSelected =
                        selectedEntry?.product.id === entry.product.id;
                      return (
                        <tr
                          key={entry.product.id}
                          className={
                            isSelected ? "bg-zinc-50" : "hover:bg-zinc-50/70"
                          }
                        >
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2.5">
                              <Image
                                src={entry.product.imageSrc}
                                alt={entry.product.imageAlt}
                                width={40}
                                height={40}
                                className="h-10 w-10 shrink-0 rounded-xl border border-zinc-200 object-cover"
                              />
                              <div className="min-w-0 max-w-[180px]">
                                <p className="truncate font-medium text-zinc-950">
                                  {entry.product.name}
                                </p>
                                <p className="text-xs text-zinc-500">
                                  {entry.product.categoryLabel} ·{" "}
                                  {entry.listingStatus}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5 text-xs text-zinc-700">
                            {entry.product.storeName}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5 font-mono text-xs font-semibold text-zinc-950">
                            {formatCurrencyFromCents(entry.product.priceCents)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ${getModerationBadgeClass(entry.moderationStatus)}`}
                            >
                              {entry.moderationStatus}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedProductId(entry.product.id)
                              }
                              className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-900 hover:bg-zinc-100"
                            >
                              Moderate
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

        {/* Product Details & Moderation Controls */}
        <aside className="space-y-6">
          <div className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
            {selectedEntry ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3 border-b border-zinc-100 pb-4">
                  <Image
                    src={selectedEntry.product.imageSrc}
                    alt={selectedEntry.product.imageAlt}
                    width={52}
                    height={52}
                    className="h-13 w-13 shrink-0 rounded-xl border border-zinc-200 object-cover"
                  />
                  <div className="min-w-0">
                    <h2 className="font-display text-base font-semibold text-zinc-950">
                      {selectedEntry.product.name}
                    </h2>
                    <p className="text-xs text-zinc-500">
                      {selectedEntry.product.storeName} ·{" "}
                      {formatCurrencyFromCents(selectedEntry.product.priceCents)}
                    </p>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-zinc-600">
                  {selectedEntry.product.shortDescription}
                </p>

                <div>
                  <label
                    htmlFor="moderation-reason-input"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
                  >
                    Demo Moderation Note
                  </label>
                  <input
                    id="moderation-reason-input"
                    value={moderationReason}
                    onChange={(e) => setModerationReason(e.target.value)}
                    className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleModerate(selectedEntry, "Flagged")}
                    className="inline-flex items-center gap-1.5 rounded-full bg-zinc-950 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
                  >
                    <Flag className="h-3 w-3" />
                    Flag (Demo)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleModerate(selectedEntry, "Hidden (Demo)")
                    }
                    className="rounded-full border border-zinc-300 bg-zinc-100 px-3.5 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-200"
                  >
                    Hide (Demo)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModerate(selectedEntry, "Clear")}
                    className="rounded-full border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                  >
                    Restore Clear
                  </button>
                </div>

                <div className="border-t border-zinc-100 pt-3">
                  <Link
                    href={`/products/${selectedEntry.product.slug}`}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-900 underline"
                  >
                    View public product page
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            ) : (
              <p className="text-sm text-zinc-500">
                Select a product to review.
              </p>
            )}
          </div>

          {/* Moderation History */}
          <div className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-zinc-800" />
                <h2 className="font-display text-base font-semibold text-zinc-950">
                  Moderation History
                </h2>
              </div>
              {moderationHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearModerationHistory();
                    setFeedback("Cleared demo moderation history and overrides.");
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:underline"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear Moderation History
                </button>
              )}
            </div>

            {moderationHistory.length === 0 ? (
              <p className="mt-3 text-xs text-zinc-500">
                No demo moderation actions recorded yet.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-zinc-100">
                {moderationHistory.slice(0, 6).map((item) => (
                  <div key={item.id} className="py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-zinc-950">
                        {item.productName}
                      </span>
                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700">
                        {item.action}
                      </span>
                    </div>
                    <p className="mt-0.5 text-zinc-500">{item.reason}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-zinc-400">
                      {formatAdminTimestamp(item.timestamp)} UTC
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
