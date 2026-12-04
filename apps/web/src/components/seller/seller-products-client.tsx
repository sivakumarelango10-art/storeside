"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Edit3, Package, Plus, Search, Trash2, X } from "lucide-react";
import { useSeller } from "@/components/providers/seller-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SELLER_CATEGORY_OPTIONS } from "@/data/seller";
import { formatCurrencyFromCents } from "@/lib/format";
import { getStockLevelBadge } from "@/lib/seller";
import type { SellerProduct, SellerProductStatus } from "@/types/seller";

export function SellerProductsClient() {
  const { activeStore, activeStoreProducts, deleteSellerProduct } = useSeller();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState<string>("all");
  const [statusFilter, setStatusFilter] = React.useState<
    "all" | SellerProductStatus
  >("all");
  const [pendingDelete, setPendingDelete] =
    React.useState<SellerProduct | null>(null);
  const [deletedBanner, setDeletedBanner] = React.useState<string | null>(null);

  const filteredProducts = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return activeStoreProducts.filter((product) => {
      if (categoryFilter !== "all" && product.category !== categoryFilter) {
        return false;
      }
      if (statusFilter !== "all" && product.status !== statusFilter) {
        return false;
      }
      if (query.length > 0) {
        const matchesName = product.name.toLowerCase().includes(query);
        const matchesSku = product.sku.toLowerCase().includes(query);
        if (!matchesName && !matchesSku) {
          return false;
        }
      }
      return true;
    });
  }, [activeStoreProducts, categoryFilter, searchQuery, statusFilter]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    categoryFilter !== "all" ||
    statusFilter !== "all";

  const handleClearFilters = () => {
    setSearchQuery("");
    setCategoryFilter("all");
    setStatusFilter("all");
  };

  const handleConfirmDelete = () => {
    if (!pendingDelete) {
      return;
    }
    const deletedName = pendingDelete.name;
    deleteSellerProduct(pendingDelete.id);
    setPendingDelete(null);
    setDeletedBanner(`"${deletedName}" was removed from your demo catalog.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-linen bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-pine">
            Catalog Management
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-ink">
            {activeStore.name} Products
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Manage pricing, SKU codes, stock counts, and draft/published
            visibility in your local demo catalog.
          </p>
        </div>

        <Link
          href="/seller/products/new"
          className="inline-flex h-10 items-center gap-2 rounded-full bg-pine px-5 text-sm font-medium text-white transition-colors hover:bg-pine-hover"
        >
          <Plus className="h-4 w-4" />
          Add Product
        </Link>
      </div>

      {/* Feedback Banner */}
      {deletedBanner && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-linen bg-surface-sage/70 px-4 py-3 text-sm text-ink">
          <span>{deletedBanner}</span>
          <button
            type="button"
            onClick={() => setDeletedBanner(null)}
            className="rounded-full p-1 text-ink-muted hover:bg-white hover:text-ink"
            aria-label="Dismiss message"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Delete Confirmation Card */}
      {pendingDelete && (
        <div
          role="alertdialog"
          aria-labelledby="delete-product-title"
          className="rounded-3xl border border-amber-warm/40 bg-amber-warm/10 p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2
                id="delete-product-title"
                className="font-display text-base font-semibold text-ink"
              >
                Delete &ldquo;{pendingDelete.name}&rdquo;?
              </h2>
              <p className="mt-1 text-xs text-ink-secondary">
                SKU {pendingDelete.sku} will be removed from this browser&apos;s
                demo seller catalog. Public catalog items remain safe on page
                reset if storage is cleared.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPendingDelete(null)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleConfirmDelete}
                className="bg-amber-warm hover:bg-amber-warm/90"
              >
                Confirm Delete
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="rounded-3xl border border-linen bg-white p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <Input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search by product name or SKU..."
              aria-label="Search seller products"
              className="pl-10"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="seller-product-category-filter" className="sr-only">
              Filter by category
            </label>
            <select
              id="seller-product-category-filter"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              className="h-11 w-full rounded-xl border border-linen bg-white px-3.5 text-sm text-ink focus:border-pine focus:outline-none"
            >
              <option value="all">All categories</option>
              {SELLER_CATEGORY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="seller-product-status-filter" className="sr-only">
              Filter by status
            </label>
            <select
              id="seller-product-status-filter"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(
                  event.target.value as "all" | SellerProductStatus,
                )
              }
              className="h-11 w-full rounded-xl border border-linen bg-white px-3.5 text-sm text-ink focus:border-pine focus:outline-none"
            >
              <option value="all">All statuses</option>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 md:col-span-2 md:justify-end">
            <span className="text-xs font-medium text-ink-muted">
              {filteredProducts.length} of {activeStoreProducts.length}
            </span>
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={handleClearFilters}>
                Clear
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Empty State */}
      {filteredProducts.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-linen bg-white p-10 text-center shadow-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-surface text-ink-muted">
            <Package className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-ink">
            {hasActiveFilters
              ? "No products match your filters"
              : "No products in this store yet"}
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {hasActiveFilters
              ? "Try clearing your search or status filter."
              : "Create your first demo listing to showcase in this seller workspace."}
          </p>
          <div className="mt-5 flex justify-center gap-3">
            {hasActiveFilters ? (
              <Button variant="outline" size="sm" onClick={handleClearFilters}>
                Reset Filters
              </Button>
            ) : (
              <Link
                href="/seller/products/new"
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-pine px-4 text-xs font-medium text-white hover:bg-pine-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                Add First Product
              </Link>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-3xl border border-linen bg-white shadow-xs md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-linen bg-surface text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-4 py-3.5">Product</th>
                    <th className="px-3 py-3.5">SKU</th>
                    <th className="px-3 py-3.5">Category</th>
                    <th className="px-3 py-3.5">Price</th>
                    <th className="px-3 py-3.5">Stock</th>
                    <th className="px-3 py-3.5">Status</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linen">
                  {filteredProducts.map((product) => {
                    const stockBadge = getStockLevelBadge(product.stockCount);
                    return (
                      <tr
                        key={product.id}
                        className="transition-colors hover:bg-surface/40"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <Image
                              src={product.imageSrc}
                              alt={product.imageAlt}
                              width={40}
                              height={40}
                              unoptimized={!product.imageSrc.startsWith("/")}
                              className="h-10 w-10 shrink-0 rounded-xl border border-linen object-cover"
                            />
                            <div className="min-w-0 max-w-[200px]">
                              <p className="truncate font-medium text-ink">
                                {product.name}
                              </p>
                              <p className="truncate text-xs text-ink-muted">
                                {product.ecoBadge}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 font-mono text-xs text-ink-secondary">
                          {product.sku}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-xs text-ink-secondary">
                          {product.categoryLabel}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 font-mono text-sm font-semibold text-ink">
                          <span>
                            {formatCurrencyFromCents(product.priceCents)}
                          </span>
                          {product.compareAtCents && (
                            <span className="ml-1.5 text-xs font-normal text-ink-muted line-through">
                              {formatCurrencyFromCents(product.compareAtCents)}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5">
                          <Badge variant={stockBadge.variant}>
                            {product.stockCount} units
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5">
                          <Badge
                            variant={
                              product.status === "published" ? "eco" : "neutral"
                            }
                          >
                            {product.status === "published"
                              ? "Published"
                              : "Draft"}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <Link
                              href={`/seller/products/${product.id}/edit`}
                              className="inline-flex h-8 items-center gap-1 rounded-full border border-linen bg-white px-3 text-xs font-medium text-ink transition-colors hover:bg-surface"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Edit
                            </Link>
                            <button
                              type="button"
                              onClick={() => setPendingDelete(product)}
                              className="inline-flex h-8 items-center gap-1 rounded-full border border-linen bg-white px-3 text-xs font-medium text-amber-warm transition-colors hover:bg-amber-warm/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
            {filteredProducts.map((product) => {
              const stockBadge = getStockLevelBadge(product.stockCount);
              return (
                <div
                  key={product.id}
                  className="rounded-2xl border border-linen bg-white p-4 shadow-xs"
                >
                  <div className="flex items-start gap-3">
                    <Image
                      src={product.imageSrc}
                      alt={product.imageAlt}
                      width={56}
                      height={56}
                      unoptimized={!product.imageSrc.startsWith("/")}
                      className="h-14 w-14 shrink-0 rounded-xl border border-linen object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="truncate font-semibold text-ink">
                          {product.name}
                        </p>
                        <Badge
                          variant={
                            product.status === "published" ? "eco" : "neutral"
                          }
                        >
                          {product.status === "published"
                            ? "Published"
                            : "Draft"}
                        </Badge>
                      </div>
                      <p className="mt-0.5 font-mono text-xs text-ink-muted">
                        {product.sku} · {product.categoryLabel}
                      </p>
                      <div className="mt-2 flex items-center justify-between">
                        <span className="font-mono text-sm font-semibold text-ink">
                          {formatCurrencyFromCents(product.priceCents)}
                        </span>
                        <Badge variant={stockBadge.variant}>
                          {product.stockCount} in stock
                        </Badge>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-end gap-2 border-t border-linen pt-3">
                    <Link
                      href={`/seller/products/${product.id}/edit`}
                      className="inline-flex h-8 items-center gap-1 rounded-full border border-linen px-3 text-xs font-medium text-ink"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </Link>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(product)}
                      className="inline-flex h-8 items-center gap-1 rounded-full border border-linen px-3 text-xs font-medium text-amber-warm"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
