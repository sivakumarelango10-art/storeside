"use client";

import * as React from "react";
import Image from "next/image";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  History,
  Minus,
  Plus,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { useSeller } from "@/components/providers/seller-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  INVENTORY_ADJUSTMENT_REASONS,
  LOW_STOCK_THRESHOLD,
} from "@/data/seller";
import { getStockLevelBadge } from "@/lib/seller";
import type { SellerProduct } from "@/types/seller";

type StockFilter = "all" | "in_stock" | "low_stock" | "out_of_stock";

export function SellerInventoryClient() {
  const { activeStore, activeStoreProducts, adjustInventory, inventoryLogs } =
    useSeller();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [stockFilter, setStockFilter] = React.useState<StockFilter>("all");
  const [editingProduct, setEditingProduct] =
    React.useState<SellerProduct | null>(null);
  const [nextQuantityInput, setNextQuantityInput] = React.useState("");
  const [reasonSelect, setReasonSelect] = React.useState(
    INVENTORY_ADJUSTMENT_REASONS[0] ?? "Restock batch received",
  );
  const [customReason, setCustomReason] = React.useState("");
  const [adjustError, setAdjustError] = React.useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = React.useState<string | null>(
    null,
  );

  const summary = React.useMemo(() => {
    const totalSkus = activeStoreProducts.length;
    const totalUnits = activeStoreProducts.reduce(
      (sum, item) => sum + item.stockCount,
      0,
    );
    const lowStock = activeStoreProducts.filter(
      (item) => item.stockCount > 0 && item.stockCount <= LOW_STOCK_THRESHOLD,
    ).length;
    const outOfStock = activeStoreProducts.filter(
      (item) => item.stockCount <= 0,
    ).length;
    return { totalSkus, totalUnits, lowStock, outOfStock };
  }, [activeStoreProducts]);

  const filteredProducts = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return activeStoreProducts.filter((product) => {
      if (stockFilter === "in_stock" && product.stockCount <= LOW_STOCK_THRESHOLD) {
        return false;
      }
      if (
        stockFilter === "low_stock" &&
        (product.stockCount <= 0 || product.stockCount > LOW_STOCK_THRESHOLD)
      ) {
        return false;
      }
      if (stockFilter === "out_of_stock" && product.stockCount > 0) {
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
  }, [activeStoreProducts, searchQuery, stockFilter]);

  const openAdjustModal = (product: SellerProduct) => {
    setEditingProduct(product);
    setNextQuantityInput(String(product.stockCount));
    setReasonSelect(
      INVENTORY_ADJUSTMENT_REASONS[0] ?? "Restock batch received",
    );
    setCustomReason("");
    setAdjustError(null);
  };

  const handleSaveAdjustment = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingProduct) {
      return;
    }

    const parsed = Number(nextQuantityInput);
    if (
      nextQuantityInput.trim().length === 0 ||
      !Number.isInteger(parsed) ||
      parsed < 0
    ) {
      setAdjustError("Quantity must be 0 or a positive whole number.");
      return;
    }

    const effectiveReason =
      reasonSelect === "custom" ? customReason.trim() : reasonSelect;
    if (!effectiveReason) {
      setAdjustError("Please provide an adjustment reason.");
      return;
    }

    const record = adjustInventory(
      editingProduct.id,
      parsed,
      effectiveReason,
    );
    if (record) {
      setFeedbackMessage(
        `Updated ${record.sku} (${record.productName}) from ${record.previousQuantity} to ${record.newQuantity} units.`,
      );
    }
    setEditingProduct(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-linen bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-pine">
            Demo Stock Control
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-ink">
            {activeStore.name} Inventory
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Monitor available quantities, low-stock thresholds, and record demo
            stock adjustments locally.
          </p>
        </div>

        <Badge variant="neutral">Demo-Only Inventory</Badge>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <div className="rounded-3xl border border-linen bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-ink-muted">Total SKUs</p>
          <p className="mt-2 font-display text-2xl font-semibold text-ink">
            {summary.totalSkus}
          </p>
        </div>
        <div className="rounded-3xl border border-linen bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-ink-muted">Units Available</p>
          <p className="mt-2 font-display text-2xl font-semibold text-pine">
            {summary.totalUnits}
          </p>
        </div>
        <div className="rounded-3xl border border-linen bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-ink-muted">Low Stock</p>
          <p className="mt-2 font-display text-2xl font-semibold text-amber-warm">
            {summary.lowStock}
          </p>
        </div>
        <div className="rounded-3xl border border-linen bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-ink-muted">Out of Stock</p>
          <p className="mt-2 font-display text-2xl font-semibold text-ink">
            {summary.outOfStock}
          </p>
        </div>
      </div>

      {feedbackMessage && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-linen bg-surface-sage/80 px-4 py-3 text-sm text-pine">
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4" />
            {feedbackMessage}
          </span>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Stock Adjustment Inline Panel */}
      {editingProduct && (
        <section
          aria-labelledby="adjust-stock-heading"
          className="rounded-3xl border border-pine/30 bg-white p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-linen pb-4">
            <div>
              <h2
                id="adjust-stock-heading"
                className="font-display text-lg font-semibold text-ink"
              >
                Adjust Stock: {editingProduct.name}
              </h2>
              <p className="mt-0.5 font-mono text-xs text-ink-muted">
                {editingProduct.sku} · Current quantity:{" "}
                {editingProduct.stockCount} units
              </p>
            </div>
            <Badge variant="neutral">Local Demo Action</Badge>
          </div>

          <form
            onSubmit={handleSaveAdjustment}
            className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-12"
          >
            <div className="md:col-span-4">
              <label
                htmlFor="inventory-new-qty"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                New Quantity
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const current = Math.max(
                      0,
                      (Number(nextQuantityInput) || 0) - 1,
                    );
                    setNextQuantityInput(String(current));
                  }}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-linen bg-surface text-ink hover:bg-surface-muted"
                  aria-label="Decrease quantity by 1"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <Input
                  id="inventory-new-qty"
                  type="number"
                  min="0"
                  step="1"
                  value={nextQuantityInput}
                  onChange={(e) => {
                    setNextQuantityInput(e.target.value);
                    setAdjustError(null);
                  }}
                  className="text-center font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    const current = Math.max(
                      0,
                      (Number(nextQuantityInput) || 0) + 1,
                    );
                    setNextQuantityInput(String(current));
                  }}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-linen bg-surface text-ink hover:bg-surface-muted"
                  aria-label="Increase quantity by 1"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="md:col-span-5">
              <label
                htmlFor="inventory-reason-select"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Adjustment Reason
              </label>
              <select
                id="inventory-reason-select"
                value={reasonSelect}
                onChange={(e) => {
                  setReasonSelect(e.target.value);
                  setAdjustError(null);
                }}
                className="h-11 w-full rounded-xl border border-linen bg-white px-3.5 text-sm text-ink focus:border-pine focus:outline-none"
              >
                {INVENTORY_ADJUSTMENT_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
                <option value="custom">Other reason...</option>
              </select>

              {reasonSelect === "custom" && (
                <Input
                  value={customReason}
                  onChange={(e) => {
                    setCustomReason(e.target.value);
                    setAdjustError(null);
                  }}
                  placeholder="Enter custom adjustment reason"
                  className="mt-2"
                  aria-label="Custom adjustment reason"
                />
              )}
            </div>

            <div className="flex items-end gap-2 md:col-span-3">
              <Button type="submit" className="flex-1">
                Save Stock
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingProduct(null)}
              >
                Cancel
              </Button>
            </div>
          </form>

          {adjustError && (
            <p className="mt-3 text-xs text-amber-warm">{adjustError}</p>
          )}
        </section>
      )}

      {/* Search & Filter */}
      <div className="rounded-3xl border border-linen bg-white p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-7">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search inventory by product name or SKU..."
              aria-label="Search inventory"
              className="pl-10"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="inventory-stock-filter" className="sr-only">
              Filter by stock level
            </label>
            <select
              id="inventory-stock-filter"
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as StockFilter)}
              className="h-11 w-full rounded-xl border border-linen bg-white px-3.5 text-sm text-ink focus:border-pine focus:outline-none"
            >
              <option value="all">All stock levels</option>
              <option value="in_stock">Healthy stock (&gt; 5)</option>
              <option value="low_stock">Low stock (1–5)</option>
              <option value="out_of_stock">Out of stock (0)</option>
            </select>
          </div>

          <div className="flex items-center justify-end md:col-span-2">
            {(searchQuery || stockFilter !== "all") && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery("");
                  setStockFilter("all");
                }}
              >
                Reset
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Inventory Table */}
      {filteredProducts.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-linen bg-white p-10 text-center shadow-xs">
          <Boxes className="mx-auto h-10 w-10 text-ink-muted" />
          <h2 className="mt-3 font-display text-lg font-semibold text-ink">
            No matching inventory items
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Adjust your search or stock filter to view SKUs.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-3xl border border-linen bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-linen bg-surface text-xs font-semibold uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="px-5 py-3.5">Product</th>
                  <th className="px-4 py-3.5">SKU</th>
                  <th className="px-4 py-3.5">Available Qty</th>
                  <th className="px-4 py-3.5">Indicator</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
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
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <Image
                            src={product.imageSrc}
                            alt={product.imageAlt}
                            width={40}
                            height={40}
                            unoptimized={!product.imageSrc.startsWith("/")}
                            className="h-10 w-10 shrink-0 rounded-xl border border-linen object-cover"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-ink">
                              {product.name}
                            </p>
                            <p className="text-xs text-ink-muted">
                              {product.categoryLabel}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 font-mono text-xs text-ink-secondary">
                        {product.sku}
                      </td>
                      <td className="px-4 py-4 font-mono text-sm font-semibold text-ink">
                        {product.stockCount}
                      </td>
                      <td className="px-4 py-4">
                        <Badge variant={stockBadge.variant}>
                          {product.stockCount <= LOW_STOCK_THRESHOLD && (
                            <AlertTriangle className="mr-1 h-3 w-3" />
                          )}
                          {stockBadge.label}
                        </Badge>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openAdjustModal(product)}
                          className="gap-1.5"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          Adjust Stock
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recent Adjustments Log */}
      <section className="rounded-3xl border border-linen bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-pine" />
          <h2 className="font-display text-lg font-semibold text-ink">
            Recent Stock Adjustments
          </h2>
        </div>
        <p className="mt-1 text-xs text-ink-muted">
          Demo audit trail stored locally in your browser.
        </p>

        {inventoryLogs.length === 0 ? (
          <p className="mt-4 text-sm text-ink-secondary">
            No stock adjustments recorded for {activeStore.name} yet.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-linen">
            {inventoryLogs.slice(0, 6).map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
              >
                <div>
                  <p className="font-medium text-ink">
                    {log.productName}{" "}
                    <span className="font-mono text-ink-muted">({log.sku})</span>
                  </p>
                  <p className="text-ink-muted">{log.reason}</p>
                </div>
                <div className="text-right">
                  <span
                    className={`font-mono font-semibold ${
                      log.delta >= 0 ? "text-pine" : "text-amber-warm"
                    }`}
                  >
                    {log.delta >= 0 ? `+${log.delta}` : log.delta} units
                  </span>
                  <p className="text-ink-muted">
                    {log.previousQuantity} &rarr; {log.newQuantity}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
