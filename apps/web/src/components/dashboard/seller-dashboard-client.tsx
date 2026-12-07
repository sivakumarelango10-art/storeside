"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FolderTree,
  Loader2,
  Package,
  Plus,
  RotateCcw,
  Search,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { getAdminApiErrorMessage } from "@/lib/api-client";
import {
  createMerchantCategory,
  createMerchantProduct,
  deleteMerchantCategory,
  listMerchantCategories,
  listMerchantProducts,
} from "@/lib/api/catalog";
import { formatCurrency } from "@/lib/format";
import type {
  MerchantCategory,
  MerchantProductSummary,
  PaginationMeta,
  ProductStatus,
} from "@/types/api";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ProductEditorPanel } from "@/components/dashboard/product-editor-panel";
import { SellerOrdersPanel } from "@/components/dashboard/seller-orders-panel";
import { SellerStaffPanel } from "@/components/dashboard/seller-staff-panel";

function hasPermission(permissions: readonly string[], perm: string): boolean {
  return permissions.includes("*") || permissions.includes(perm);
}

function slugifyText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function SellerDashboardClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    profile,
    isLoading: isAuthLoading,
    isAuthenticated,
    getAccessToken,
  } = useAuth();

  const memberships = React.useMemo(
    () => profile?.memberships ?? [],
    [profile]
  );

  const requestedStoreId = searchParams.get("storeId");
  const selectedMembership = React.useMemo(() => {
    if (memberships.length === 0) return null;
    if (requestedStoreId) {
      const matched = memberships.find((m) => m.storeId === requestedStoreId);
      if (matched) return matched;
    }
    return memberships[0] ?? null;
  }, [memberships, requestedStoreId]);

  const activeStoreId = selectedMembership?.storeId ?? "";
  const canReadCatalog = Boolean(
    selectedMembership &&
      hasPermission(selectedMembership.permissions, "catalog:read")
  );
  const canWriteCatalog = Boolean(
    selectedMembership &&
      hasPermission(selectedMembership.permissions, "catalog:write")
  );
  const canWriteInventory = Boolean(
    selectedMembership &&
      hasPermission(selectedMembership.permissions, "inventory:write")
  );
  const canReadOrders = Boolean(
    selectedMembership &&
      hasPermission(selectedMembership.permissions, "orders:read")
  );
  const canWriteOrders = Boolean(
    selectedMembership &&
      hasPermission(selectedMembership.permissions, "orders:write")
  );
  const canReadStaff = Boolean(
    selectedMembership &&
      hasPermission(selectedMembership.permissions, "staff:read")
  );
  const canWriteStaff = Boolean(
    selectedMembership &&
      hasPermission(selectedMembership.permissions, "staff:write")
  );

  const rawTab = searchParams.get("tab");
  const requestedTab =
    rawTab === "orders"
      ? "orders"
      : rawTab === "staff"
        ? "staff"
        : "catalog";
  const [activeTab, setActiveTab] = React.useState<
    "catalog" | "orders" | "staff"
  >(requestedTab);

  const [categories, setCategories] = React.useState<MerchantCategory[]>([]);
  const [products, setProducts] = React.useState<MerchantProductSummary[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta>({
    page: 1,
    limit: 12,
    total: 0,
    totalPages: 0,
  });
  const [statusFilter, setStatusFilter] = React.useState<ProductStatus | "all">(
    "all"
  );
  const [searchTerm, setSearchTerm] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [loading, setLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  // Selected product for inline editing
  const [activeProductId, setActiveProductId] = React.useState<string | null>(
    null
  );

  // Create category form
  const [catFormOpen, setCatFormOpen] = React.useState(false);
  const [catName, setCatName] = React.useState("");
  const [catSlug, setCatSlug] = React.useState("");
  const [catSlugTouched, setCatSlugTouched] = React.useState(false);
  const [catSaving, setCatSaving] = React.useState(false);

  // Create product form
  const [createOpen, setCreateOpen] = React.useState(false);
  const [prodTitle, setProdTitle] = React.useState("");
  const [prodSlug, setProdSlug] = React.useState("");
  const [prodSlugTouched, setProdSlugTouched] = React.useState(false);
  const [prodDesc, setProdDesc] = React.useState("");
  const [prodPrice, setProdPrice] = React.useState("499");
  const [prodComparePrice, setProdComparePrice] = React.useState("");
  const [prodStatus, setProdStatus] = React.useState<"draft" | "active">(
    "draft"
  );
  const [prodCategoryIds, setProdCategoryIds] = React.useState<string[]>([]);
  const [prodSku, setProdSku] = React.useState("");
  const [prodVariantTitle, setProdVariantTitle] = React.useState("Default");
  const [prodInitialStock, setProdInitialStock] = React.useState("10");
  const [creatingProduct, setCreatingProduct] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      router.replace("/login?next=/dashboard");
    }
  }, [isAuthenticated, isAuthLoading, router]);

  const loadStoreCatalog = React.useCallback(
    async (signal?: AbortSignal) => {
      if (!activeStoreId || !canReadCatalog) return;
      const token = await getAccessToken();
      if (!token) return;

      setLoading(true);
      setErrorMessage(null);
      try {
        const [cats, prods] = await Promise.all([
          listMerchantCategories(token, activeStoreId, signal),
          listMerchantProducts(
            token,
            activeStoreId,
            {
              page,
              limit: 12,
              status: statusFilter !== "all" ? statusFilter : undefined,
              search: searchTerm.trim() || undefined,
            },
            signal
          ),
        ]);
        setCategories(cats);
        setProducts(prods.items);
        setMeta(prods.meta);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        setErrorMessage(getAdminApiErrorMessage(error));
      } finally {
        setLoading(false);
      }
    },
    [activeStoreId, canReadCatalog, getAccessToken, page, statusFilter, searchTerm]
  );

  React.useEffect(() => {
    if (!isAuthenticated || !activeStoreId || !canReadCatalog) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => loadStoreCatalog(controller.signal));
    return () => controller.abort();
  }, [isAuthenticated, activeStoreId, canReadCatalog, reloadKey, loadStoreCatalog]);

  const handleCreateCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeStoreId) return;
    setErrorMessage(null);
    setNotice(null);

    if (!catName.trim() || !catSlug.trim()) {
      setErrorMessage("Category name and slug are required.");
      return;
    }

    const token = await getAccessToken();
    if (!token) return;

    setCatSaving(true);
    try {
      const created = await createMerchantCategory(token, activeStoreId, {
        name: catName.trim(),
        slug: catSlug.trim().toLowerCase(),
        isActive: true,
      });
      setCatName("");
      setCatSlug("");
      setCatSlugTouched(false);
      setCatFormOpen(false);
      setNotice(`Created category "${created.name}".`);
      setReloadKey((k) => k + 1);
    } catch (error) {
      setErrorMessage(getAdminApiErrorMessage(error));
    } finally {
      setCatSaving(false);
    }
  };

  const handleDeleteCategory = async (cat: MerchantCategory) => {
    if (!activeStoreId) return;
    const token = await getAccessToken();
    if (!token) return;

    setErrorMessage(null);
    setNotice(null);
    try {
      await deleteMerchantCategory(token, activeStoreId, cat.id);
      setNotice(`Deleted category "${cat.name}".`);
      setReloadKey((k) => k + 1);
    } catch (error) {
      setErrorMessage(getAdminApiErrorMessage(error));
    }
  };

  const handleCreateProduct = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeStoreId) return;
    setCreateError(null);
    setNotice(null);

    const parsedPrice = Number(prodPrice);
    if (!prodTitle.trim() || !prodSlug.trim()) {
      setCreateError("Product title and slug are required.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setCreateError("Base price must be 0 or higher.");
      return;
    }

    const trimmedCompare = prodComparePrice.trim();
    const parsedCompare =
      trimmedCompare === "" ? undefined : Number(trimmedCompare);
    if (
      parsedCompare !== undefined &&
      (!Number.isFinite(parsedCompare) || parsedCompare < 0)
    ) {
      setCreateError("Compare-at price must be 0 or higher.");
      return;
    }

    const trimmedSku = prodSku.trim();
    const parsedStock = Number(prodInitialStock);
    if (trimmedSku && (!Number.isInteger(parsedStock) || parsedStock < 0)) {
      setCreateError("Initial stock must be a non-negative integer.");
      return;
    }

    const token = await getAccessToken();
    if (!token) return;

    setCreatingProduct(true);
    try {
      const created = await createMerchantProduct(token, activeStoreId, {
        title: prodTitle.trim(),
        slug: prodSlug.trim().toLowerCase(),
        ...(prodDesc.trim() ? { description: prodDesc.trim() } : {}),
        status: prodStatus,
        basePrice: parsedPrice,
        ...(parsedCompare !== undefined ? { compareAtPrice: parsedCompare } : {}),
        ...(prodCategoryIds.length > 0 ? { categoryIds: prodCategoryIds } : {}),
        ...(trimmedSku
          ? {
              initialVariant: {
                title: prodVariantTitle.trim() || "Default",
                sku: trimmedSku,
                price: parsedPrice,
                initialStock: parsedStock,
              },
            }
          : {}),
      });

      setProdTitle("");
      setProdSlug("");
      setProdSlugTouched(false);
      setProdDesc("");
      setProdSku("");
      setProdCategoryIds([]);
      setCreateOpen(false);
      setNotice(
        `Created "${created.title}" (${created.status}). You can now upload images or adjust variants below.`
      );
      setActiveProductId(created.id);
      setReloadKey((k) => k + 1);
    } catch (error) {
      setCreateError(getAdminApiErrorMessage(error));
    } finally {
      setCreatingProduct(false);
    }
  };

  const activeProduct = React.useMemo(
    () => products.find((p) => p.id === activeProductId) ?? null,
    [products, activeProductId]
  );

  if (isAuthLoading || !isAuthenticated) {
    return (
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
        <div className="h-12 w-64 animate-pulse rounded-xl bg-surface-muted" />
        <div className="mt-6 h-64 animate-pulse rounded-3xl bg-surface" />
      </main>
    );
  }

  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:px-8"
    >
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "My Account", href: "/account" },
          { label: "Seller Studio" },
        ]}
      />

      <div className="flex flex-col justify-between gap-4 border-b border-linen pb-6 lg:flex-row lg:items-end">
        <div>
          <Badge variant="eco" className="mb-3">
            <Store className="h-3.5 w-3.5" aria-hidden="true" />
            Merchant Catalog Studio
          </Badge>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            Manage Products, Variants &amp; Stock
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            Scoped strictly to your backend-verified store memberships.
          </p>
        </div>

        {memberships.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3">
            <label
              htmlFor="dashboard-store-select"
              className="text-xs font-semibold text-ink uppercase"
            >
              Active Store:
            </label>
            <select
              id="dashboard-store-select"
              value={activeStoreId}
              onChange={(e) => {
                setActiveProductId(null);
                setPage(1);
                router.replace(
                  `/dashboard?storeId=${encodeURIComponent(e.target.value)}`
                );
              }}
              className="h-10 rounded-full border border-linen bg-white px-4 text-xs font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-pine"
            >
              {memberships.map((m) => (
                <option key={m.storeId} value={m.storeId}>
                  {m.storeName} ({m.role})
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {memberships.length === 0 ? (
        <div className="mt-10 rounded-3xl border border-dashed border-linen bg-surface/65 p-12 text-center">
          <Store className="mx-auto h-10 w-10 text-pine" aria-hidden="true" />
          <h2 className="mt-4 font-display text-2xl font-semibold text-ink">
            No store memberships found
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-secondary">
            Create your first StoreSide storefront or accept a staff invitation on your account page before adding catalog items.
          </p>
          <Link
            href="/account#stores"
            className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-pine px-7 text-sm font-semibold text-white hover:bg-pine-hover"
          >
            Go to Store Management
          </Link>
        </div>
      ) : (
        <div className="mt-8 space-y-6">
          <div className="flex flex-wrap gap-2 border-b border-linen pb-4">
            <button
              type="button"
              onClick={() => setActiveTab("catalog")}
              className={`rounded-full px-5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === "catalog"
                  ? "bg-pine text-white"
                  : "bg-surface text-ink-secondary hover:bg-surface-muted"
              }`}
            >
              Catalog &amp; Inventory
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("orders")}
              className={`rounded-full px-5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === "orders"
                  ? "bg-pine text-white"
                  : "bg-surface text-ink-secondary hover:bg-surface-muted"
              }`}
            >
              Orders &amp; Fulfillment
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("staff")}
              className={`rounded-full px-5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === "staff"
                  ? "bg-pine text-white"
                  : "bg-surface text-ink-secondary hover:bg-surface-muted"
              }`}
            >
              Team &amp; Staff
            </button>
          </div>

          {activeTab === "orders" ? (
            <SellerOrdersPanel
              key={activeStoreId}
              storeId={activeStoreId}
              storeName={selectedMembership?.storeName ?? "Store"}
              canReadOrders={canReadOrders}
              canWriteOrders={canWriteOrders}
              getAccessToken={getAccessToken}
            />
          ) : activeTab === "staff" ? (
            <SellerStaffPanel
              key={`staff:${activeStoreId}`}
              storeId={activeStoreId}
              storeName={selectedMembership?.storeName ?? "Store"}
              currentUserId={profile?.id ?? ""}
              canReadStaff={canReadStaff}
              canWriteStaff={canWriteStaff}
              getAccessToken={getAccessToken}
            />
          ) : !canReadCatalog ? (
        <div
          role="alert"
          className="rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] p-6 text-sm text-[#9a3b29]"
        >
          Your role in {selectedMembership?.storeName} does not include catalog read permissions.
        </div>
      ) : (
        <div className="space-y-8">
          {notice ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
            >
              <span className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {errorMessage}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setReloadKey((k) => k + 1)}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry
              </Button>
            </div>
          ) : null}

          {/* Categories Strip */}
          <section
            aria-labelledby="dash-cats-heading"
            className="rounded-3xl border border-linen bg-white p-5 shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <FolderTree className="h-4 w-4 text-pine" aria-hidden="true" />
                <h2
                  id="dash-cats-heading"
                  className="font-display text-lg font-semibold text-ink"
                >
                  Store Categories ({categories.length})
                </h2>
              </div>
              {canWriteCatalog ? (
                <Button
                  size="sm"
                  variant={catFormOpen ? "outline" : "secondary"}
                  onClick={() => setCatFormOpen((o) => !o)}
                >
                  {catFormOpen ? (
                    <>
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Cancel
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      New Category
                    </>
                  )}
                </Button>
              ) : null}
            </div>

            {catFormOpen ? (
              <form
                onSubmit={handleCreateCategory}
                noValidate
                className="mt-4 grid gap-3 rounded-2xl border border-linen bg-surface/65 p-4 sm:grid-cols-3"
              >
                <Input
                  placeholder="Category Name (e.g. Ceramics)"
                  value={catName}
                  onChange={(e) => {
                    const v = e.target.value;
                    setCatName(v);
                    if (!catSlugTouched) setCatSlug(slugifyText(v));
                  }}
                />
                <Input
                  placeholder="slug (e.g. ceramics)"
                  value={catSlug}
                  onChange={(e) => {
                    setCatSlugTouched(true);
                    setCatSlug(e.target.value.toLowerCase());
                  }}
                  className="font-mono"
                />
                <Button type="submit" size="sm" disabled={catSaving}>
                  {catSaving ? "Saving..." : "Save Category"}
                </Button>
              </form>
            ) : null}

            <div className="mt-3 flex flex-wrap gap-2">
              {categories.length === 0 ? (
                <span className="text-xs text-ink-muted">
                  No categories yet. Create categories to organize your products.
                </span>
              ) : (
                categories.map((cat) => (
                  <span
                    key={cat.id}
                    className="inline-flex items-center gap-2 rounded-full border border-linen bg-surface px-3 py-1 text-xs font-medium text-ink"
                  >
                    <span>
                      {cat.name}{" "}
                      <span className="font-mono text-[11px] text-ink-muted">
                        ({cat.productCount})
                      </span>
                    </span>
                    {canWriteCatalog ? (
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat)}
                        aria-label={`Delete category ${cat.name}`}
                        className="text-ink-muted hover:text-[#9a3b29] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : null}
                  </span>
                ))
              )}
            </div>
          </section>

          {/* Create Product Toggle + Form */}
          <section className="rounded-3xl border border-linen bg-white p-6 shadow-xs">
            <div className="flex flex-col justify-between gap-4 border-b border-linen pb-4 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5">
                <Package className="h-5 w-5 text-pine" aria-hidden="true" />
                <div>
                  <h2 className="font-display text-xl font-semibold text-ink">
                    Products ({meta.total})
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Draft, publish, manage variants, adjust stock, and upload media
                  </p>
                </div>
              </div>

              {canWriteCatalog ? (
                <Button
                  variant={createOpen ? "outline" : "primary"}
                  size="sm"
                  onClick={() => {
                    setCreateOpen((o) => !o);
                    setCreateError(null);
                  }}
                >
                  {createOpen ? (
                    <>
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Close Form
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Create Product
                    </>
                  )}
                </Button>
              ) : null}
            </div>

            {createOpen ? (
              <form
                onSubmit={handleCreateProduct}
                noValidate
                className="mt-5 space-y-4 rounded-2xl border border-[#cfe0d4] bg-surface/65 p-5"
              >
                <h3 className="font-display text-lg font-semibold text-ink">
                  New Product Listing
                </h3>

                {createError ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#e6cbc4] bg-[#fdf7f5] px-3.5 py-2.5 text-xs font-medium text-[#9a3b29]"
                  >
                    {createError}
                  </div>
                ) : null}

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label
                      htmlFor="new-prod-title"
                      className="block text-xs font-semibold text-ink uppercase"
                    >
                      Title
                    </label>
                    <Input
                      id="new-prod-title"
                      required
                      value={prodTitle}
                      onChange={(e) => {
                        const v = e.target.value;
                        setProdTitle(v);
                        if (!prodSlugTouched) setProdSlug(slugifyText(v));
                      }}
                      placeholder="Speckled Stoneware Carafe"
                      className="mt-1.5"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-prod-slug"
                      className="block text-xs font-semibold text-ink uppercase"
                    >
                      Slug
                    </label>
                    <Input
                      id="new-prod-slug"
                      required
                      value={prodSlug}
                      onChange={(e) => {
                        setProdSlugTouched(true);
                        setProdSlug(e.target.value.toLowerCase());
                      }}
                      placeholder="speckled-stoneware-carafe"
                      className="mt-1.5 font-mono"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-prod-status"
                      className="block text-xs font-semibold text-ink uppercase"
                    >
                      Initial Status
                    </label>
                    <select
                      id="new-prod-status"
                      value={prodStatus}
                      onChange={(e) =>
                        setProdStatus(e.target.value as "draft" | "active")
                      }
                      className="mt-1.5 h-11 w-full rounded-xl border border-linen bg-white px-4 text-sm text-ink"
                    >
                      <option value="draft">Draft (hidden)</option>
                      <option value="active">Published (live)</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="new-prod-price"
                      className="block text-xs font-semibold text-ink uppercase"
                    >
                      Base Price
                    </label>
                    <Input
                      id="new-prod-price"
                      type="number"
                      step="0.01"
                      min="0"
                      value={prodPrice}
                      onChange={(e) => setProdPrice(e.target.value)}
                      className="mt-1.5 font-mono"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-prod-compare"
                      className="block text-xs font-semibold text-ink uppercase"
                    >
                      Compare-At Price (optional)
                    </label>
                    <Input
                      id="new-prod-compare"
                      type="number"
                      step="0.01"
                      min="0"
                      value={prodComparePrice}
                      onChange={(e) => setProdComparePrice(e.target.value)}
                      className="mt-1.5 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="new-prod-desc"
                    className="block text-xs font-semibold text-ink uppercase"
                  >
                    Description (optional)
                  </label>
                  <textarea
                    id="new-prod-desc"
                    rows={2}
                    value={prodDesc}
                    onChange={(e) => setProdDesc(e.target.value)}
                    placeholder="Small-batch handmade item crafted from natural materials."
                    className="mt-1.5 w-full rounded-xl border border-linen bg-white px-4 py-2 text-sm text-ink"
                  />
                </div>

                {categories.length > 0 ? (
                  <div>
                    <p className="text-xs font-semibold text-ink uppercase">
                      Assign Categories
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {categories.map((cat) => {
                        const checked = prodCategoryIds.includes(cat.id);
                        return (
                          <label
                            key={cat.id}
                            className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
                              checked
                                ? "border-pine bg-surface-sage text-pine"
                                : "border-linen bg-white text-ink-secondary"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setProdCategoryIds((prev) =>
                                  prev.includes(cat.id)
                                    ? prev.filter((id) => id !== cat.id)
                                    : [...prev, cat.id]
                                )
                              }
                              className="accent-pine"
                            />
                            {cat.name}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="grid gap-3 border-t border-linen pt-4 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="new-prod-sku"
                      className="block text-[11px] font-semibold text-ink uppercase"
                    >
                      Initial Variant SKU (optional)
                    </label>
                    <Input
                      id="new-prod-sku"
                      value={prodSku}
                      onChange={(e) => setProdSku(e.target.value)}
                      placeholder="e.g. CARAFE-01"
                      className="mt-1 h-9 font-mono"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-prod-vtitle"
                      className="block text-[11px] font-semibold text-ink uppercase"
                    >
                      Variant Name
                    </label>
                    <Input
                      id="new-prod-vtitle"
                      value={prodVariantTitle}
                      onChange={(e) => setProdVariantTitle(e.target.value)}
                      className="mt-1 h-9"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-prod-stock"
                      className="block text-[11px] font-semibold text-ink uppercase"
                    >
                      Initial Stock
                    </label>
                    <Input
                      id="new-prod-stock"
                      type="number"
                      min="0"
                      value={prodInitialStock}
                      onChange={(e) => setProdInitialStock(e.target.value)}
                      className="mt-1 h-9 font-mono"
                    />
                  </div>
                </div>

                <Button type="submit" variant="primary" disabled={creatingProduct}>
                  {creatingProduct ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Creating...
                    </>
                  ) : prodStatus === "active" ? (
                    "Create & Publish"
                  ) : (
                    "Save as Draft"
                  )}
                </Button>
              </form>
            ) : null}

            {/* Toolbar */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 sm:max-w-xs">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted"
                  aria-hidden="true"
                />
                <Input
                  placeholder="Search store products or SKU..."
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setPage(1);
                  }}
                  className="h-9 rounded-full pl-9"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(["all", "draft", "active", "archived"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setStatusFilter(st);
                      setPage(1);
                    }}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                      statusFilter === st
                        ? "bg-pine text-white"
                        : "bg-surface text-ink-secondary hover:bg-surface-muted"
                    }`}
                  >
                    {st === "active" ? "Published" : st}
                  </button>
                ))}
              </div>
            </div>

            {/* Product List */}
            {loading ? (
              <div className="mt-5 space-y-3">
                {[1, 2, 3].map((slot) => (
                  <div
                    key={slot}
                    className="h-20 animate-pulse rounded-2xl bg-surface-muted"
                  />
                ))}
              </div>
            ) : products.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-dashed border-linen bg-surface/60 p-10 text-center">
                <p className="font-display text-lg font-semibold text-ink">
                  No products found in {selectedMembership?.storeName}
                </p>
                <p className="mt-1 text-xs text-ink-secondary">
                  Click &ldquo;Create Product&rdquo; above to add your first draft or published item.
                </p>
              </div>
            ) : (
              <>
                <ul className="mt-5 space-y-3">
                  {products.map((prod) => {
                    const primary =
                      prod.media.find((m) => m.isPrimary) ?? prod.media[0];
                    const totalAvailable = prod.variants.reduce(
                      (sum, v) => sum + (v.inventory?.available ?? 0),
                      0
                    );
                    const isSelected = activeProductId === prod.id;
                    return (
                      <li
                        key={prod.id}
                        className={`flex flex-col justify-between gap-4 rounded-2xl border p-4 transition-colors sm:flex-row sm:items-center ${
                          isSelected
                            ? "border-pine bg-surface-sage/45"
                            : "border-linen bg-surface/40"
                        }`}
                      >
                        <div className="flex items-center gap-4">
                          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-muted text-ink-muted">
                            {primary ? (
                              <Image
                                src={primary.url}
                                alt={primary.altText ?? prod.title}
                                fill
                                sizes="56px"
                                className="object-cover"
                              />
                            ) : (
                              <Package className="h-5 w-5" aria-hidden="true" />
                            )}
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display text-base font-semibold text-ink">
                                {prod.title}
                              </span>
                              <Badge
                                variant={
                                  prod.status === "active"
                                    ? "eco"
                                    : prod.status === "draft"
                                      ? "warm"
                                      : "neutral"
                                }
                              >
                                {prod.status === "active"
                                  ? "Published"
                                  : prod.status === "draft"
                                    ? "Draft"
                                    : "Archived"}
                              </Badge>
                            </div>
                            <p className="mt-0.5 font-mono text-xs text-ink-muted">
                              /{prod.slug} ·{" "}
                              {formatCurrency(prod.basePrice, prod.currency)} ·{" "}
                              {prod.variants.length} variant(s) · {totalAvailable} in stock
                            </p>
                          </div>
                        </div>

                        <Button
                          size="sm"
                          variant={isSelected ? "primary" : "outline"}
                          onClick={() =>
                            setActiveProductId(isSelected ? null : prod.id)
                          }
                        >
                          {isSelected ? "Editing" : "Manage"}
                        </Button>
                      </li>
                    );
                  })}
                </ul>

                {meta.totalPages > 1 ? (
                  <nav
                    aria-label="Merchant products pagination"
                    className="mt-6 flex items-center justify-between border-t border-linen pt-4"
                  >
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={meta.page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      Previous
                    </Button>
                    <span className="font-mono text-xs text-ink-secondary">
                      Page {meta.page} of {meta.totalPages}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={meta.page >= meta.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </nav>
                ) : null}
              </>
            )}
          </section>

          {/* Active Product Editor */}
          {activeProduct ? (
            <ProductEditorPanel
              key={activeProduct.id}
              storeId={activeStoreId}
              product={activeProduct}
              categories={categories}
              canWriteCatalog={canWriteCatalog}
              canWriteInventory={canWriteInventory}
              getAccessToken={getAccessToken}
              onProductChanged={async () => {
                await loadStoreCatalog();
              }}
              onProductDeleted={async () => {
                setActiveProductId(null);
                setNotice("Product archived and removed from storefront.");
                await loadStoreCatalog();
              }}
              onClose={() => setActiveProductId(null)}
            />
          ) : null}
        </div>
      )}
        </div>
      )}
    </main>
  );
}
