"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  Archive,
  Boxes,
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  Layers,
  Loader2,
  Plus,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { getAdminApiErrorMessage as getApiErrorMessage } from "@/lib/api-client";
import {
  adjustVariantInventory,
  createProductVariant,
  deleteMerchantProduct,
  deleteProductMedia,
  deleteProductVariant,
  getVariantInventory,
  updateMerchantProduct,
  updateProductMedia,
  updateProductVariant,
  updateVariantInventorySettings,
  uploadProductImageFile,
} from "@/lib/api/catalog";
import { formatCurrency } from "@/lib/format";
import type {
  MerchantCategory,
  MerchantInventory,
  MerchantProductSummary,
  MerchantVariant,
} from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface ProductEditorPanelProps {
  storeId: string;
  product: MerchantProductSummary;
  categories: readonly MerchantCategory[];
  canWriteCatalog: boolean;
  canWriteInventory: boolean;
  getAccessToken: () => Promise<string | null>;
  onProductChanged: (updatedProduct?: MerchantProductSummary) => Promise<void>;
  onProductDeleted: () => Promise<void>;
  onClose: () => void;
}

type EditorTab = "details" | "variants" | "inventory" | "media";

export function ProductEditorPanel({
  storeId,
  product,
  categories,
  canWriteCatalog,
  canWriteInventory,
  getAccessToken,
  onProductChanged,
  onProductDeleted,
  onClose,
}: ProductEditorPanelProps) {
  const [activeTab, setActiveTab] = React.useState<EditorTab>("details");
  const [notice, setNotice] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  // Details form
  const [title, setTitle] = React.useState(product.title);
  const [slug, setSlug] = React.useState(product.slug);
  const [description, setDescription] = React.useState(product.description ?? "");
  const [basePrice, setBasePrice] = React.useState(String(product.basePrice));
  const [compareAtPrice, setCompareAtPrice] = React.useState(
    product.compareAtPrice !== null ? String(product.compareAtPrice) : ""
  );
  const [selectedCategoryIds, setSelectedCategoryIds] = React.useState<
    string[]
  >(product.categories.map((c) => c.id));
  const [savingDetails, setSavingDetails] = React.useState(false);

  // New variant form
  const [varTitle, setVarTitle] = React.useState("");
  const [varSku, setVarSku] = React.useState("");
  const [varPrice, setVarPrice] = React.useState(String(product.basePrice));
  const [varInitialStock, setVarInitialStock] = React.useState("0");
  const [varIsDefault, setVarIsDefault] = React.useState(
    product.variants.length === 0
  );
  const [creatingVariant, setCreatingVariant] = React.useState(false);
  const [busyVariantId, setBusyVariantId] = React.useState<string | null>(null);

  // Inventory tab
  const [selectedVariantId, setSelectedVariantId] = React.useState<string>(
    product.variants[0]?.id ?? ""
  );
  const [inventoryDetail, setInventoryDetail] =
    React.useState<MerchantInventory | null>(null);
  const [inventoryLoading, setInventoryLoading] = React.useState(false);
  const [deltaInput, setDeltaInput] = React.useState("1");
  const [adjustReason, setAdjustReason] = React.useState<
    "restock" | "adjustment" | "return"
  >("restock");
  const [adjustNote, setAdjustNote] = React.useState("");
  const [adjusting, setAdjusting] = React.useState(false);
  const [lowThresholdInput, setLowThresholdInput] = React.useState("5");
  const [trackInventoryInput, setTrackInventoryInput] = React.useState(true);
  const [savingInvSettings, setSavingInvSettings] = React.useState(false);

  // Media upload tab
  const [altText, setAltText] = React.useState("");
  const [isPrimaryUpload, setIsPrimaryUpload] = React.useState(
    product.media.length === 0
  );
  const [uploadStage, setUploadStage] = React.useState<
    "idle" | "signing" | "uploading" | "registering"
  >("idle");
  const [busyMediaId, setBusyMediaId] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const activeVariantId = product.variants.some((v) => v.id === selectedVariantId)
    ? selectedVariantId
    : (product.variants[0]?.id ?? "");

  React.useEffect(() => {
    if (activeTab !== "inventory" || !activeVariantId) return;
    let active = true;
    const controller = new AbortController();

    void getAccessToken().then(async (token) => {
      if (!active || !token) return;
      setInventoryLoading(true);
      try {
        const inv = await getVariantInventory(
          token,
          storeId,
          product.id,
          activeVariantId,
          controller.signal
        );
        if (!active) return;
        setInventoryDetail(inv);
        setLowThresholdInput(String(inv.lowStockThreshold));
        setTrackInventoryInput(inv.trackInventory);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getApiErrorMessage(error));
        }
      } finally {
        if (active) {
          setInventoryLoading(false);
        }
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [activeTab, activeVariantId, storeId, product.id, getAccessToken]);

  const toggleCategory = (catId: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const handleSaveDetails = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setNotice(null);

    const parsedBase = Number(basePrice);
    if (!Number.isFinite(parsedBase) || parsedBase < 0) {
      setErrorMessage("Base price must be 0 or higher.");
      return;
    }

    const trimmedCompare = compareAtPrice.trim();
    const parsedCompare =
      trimmedCompare === "" ? null : Number(trimmedCompare);
    if (
      parsedCompare !== null &&
      (!Number.isFinite(parsedCompare) || parsedCompare < 0)
    ) {
      setErrorMessage("Compare-at price must be 0 or higher.");
      return;
    }

    const token = await getAccessToken();
    if (!token) return;

    setSavingDetails(true);
    try {
      const updated = await updateMerchantProduct(token, storeId, product.id, {
        title: title.trim(),
        slug: slug.trim().toLowerCase(),
        description: description.trim() === "" ? null : description.trim(),
        basePrice: parsedBase,
        compareAtPrice: parsedCompare,
        categoryIds: selectedCategoryIds,
      });
      setTitle(updated.title);
      setSlug(updated.slug);
      setDescription(updated.description ?? "");
      setBasePrice(String(updated.basePrice));
      setCompareAtPrice(
        updated.compareAtPrice !== null ? String(updated.compareAtPrice) : ""
      );
      setSelectedCategoryIds(updated.categories.map((c) => c.id));
      setVarPrice(String(updated.basePrice));
      setNotice("Product details saved.");
      await onProductChanged(updated);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setSavingDetails(false);
    }
  };

  const handleStatusChange = async (nextStatus: "draft" | "active") => {
    const token = await getAccessToken();
    if (!token) return;
    setErrorMessage(null);
    setNotice(null);
    setSavingDetails(true);
    try {
      const updated = await updateMerchantProduct(token, storeId, product.id, {
        status: nextStatus,
      });
      setNotice(
        nextStatus === "active"
          ? "Product published to live storefront."
          : "Product saved as draft and hidden from storefront."
      );
      await onProductChanged(updated);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setSavingDetails(false);
    }
  };

  const handleDeleteProduct = async () => {
    const token = await getAccessToken();
    if (!token) return;
    setErrorMessage(null);
    setSavingDetails(true);
    try {
      await deleteMerchantProduct(token, storeId, product.id);
      await onProductDeleted();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
      setSavingDetails(false);
    }
  };

  const handleCreateVariant = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setNotice(null);

    const parsedPrice = Number(varPrice);
    const parsedStock = Number(varInitialStock);
    if (!varTitle.trim() || !varSku.trim()) {
      setErrorMessage("Variant title and SKU are required.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setErrorMessage("Variant price must be 0 or higher.");
      return;
    }
    if (!Number.isInteger(parsedStock) || parsedStock < 0) {
      setErrorMessage("Initial stock must be a non-negative whole number.");
      return;
    }

    const token = await getAccessToken();
    if (!token) return;

    setCreatingVariant(true);
    try {
      await createProductVariant(token, storeId, product.id, {
        title: varTitle.trim(),
        sku: varSku.trim(),
        price: parsedPrice,
        initialStock: parsedStock,
        isDefault: varIsDefault,
        isActive: true,
      });
      setVarTitle("");
      setVarSku("");
      setVarInitialStock("0");
      setVarIsDefault(false);
      setNotice("Variant added.");
      await onProductChanged();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setCreatingVariant(false);
    }
  };

  const handleToggleVariantFlag = async (
    variant: MerchantVariant,
    patch: { isDefault?: boolean; isActive?: boolean }
  ) => {
    const token = await getAccessToken();
    if (!token) return;
    setErrorMessage(null);
    setNotice(null);
    setBusyVariantId(variant.id);
    try {
      await updateProductVariant(token, storeId, product.id, variant.id, patch);
      setNotice(`Updated variant "${variant.title}".`);
      await onProductChanged();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setBusyVariantId(null);
    }
  };

  const handleDeleteVariant = async (variantId: string) => {
    const token = await getAccessToken();
    if (!token) return;
    setErrorMessage(null);
    setNotice(null);
    setBusyVariantId(variantId);
    try {
      await deleteProductVariant(token, storeId, product.id, variantId);
      setNotice("Variant removed.");
      await onProductChanged();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setBusyVariantId(null);
    }
  };

  const handleAdjustInventory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeVariantId) return;
    setErrorMessage(null);
    setNotice(null);

    const parsedDelta = Number(deltaInput);
    if (!Number.isInteger(parsedDelta) || parsedDelta === 0) {
      setErrorMessage("Stock adjustment delta must be a non-zero integer.");
      return;
    }

    const token = await getAccessToken();
    if (!token) return;

    setAdjusting(true);
    try {
      const updatedInv = await adjustVariantInventory(
        token,
        storeId,
        product.id,
        activeVariantId,
        {
          delta: parsedDelta,
          reason: adjustReason,
          ...(adjustNote.trim() ? { note: adjustNote.trim() } : {}),
        }
      );
      setInventoryDetail(updatedInv);
      setAdjustNote("");
      setNotice("Inventory adjusted and movement logged.");
      await onProductChanged();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setAdjusting(false);
    }
  };

  const handleSaveInvSettings = async () => {
    if (!activeVariantId) return;
    const threshold = Number(lowThresholdInput);
    if (!Number.isInteger(threshold) || threshold < 0) {
      setErrorMessage("Low stock threshold must be a non-negative integer.");
      return;
    }
    const token = await getAccessToken();
    if (!token) return;

    setErrorMessage(null);
    setNotice(null);
    setSavingInvSettings(true);
    try {
      const updated = await updateVariantInventorySettings(
        token,
        storeId,
        product.id,
        activeVariantId,
        {
          lowStockThreshold: threshold,
          trackInventory: trackInventoryInput,
        }
      );
      setInventoryDetail((prev) => ({
        ...updated,
        movements: prev?.movements,
      }));
      setNotice("Inventory tracking settings updated.");
      await onProductChanged();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setSavingInvSettings(false);
    }
  };

  const handleFileUpload = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);
    setNotice(null);

    const token = await getAccessToken();
    if (!token) return;

    try {
      await uploadProductImageFile({
        accessToken: token,
        storeId,
        productId: product.id,
        file,
        altText,
        isPrimary: isPrimaryUpload,
        sortOrder: product.media.length,
        onStageChange: (stage) => setUploadStage(stage),
      });
      setAltText("");
      setIsPrimaryUpload(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setNotice("Product image uploaded and attached.");
      await onProductChanged();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setUploadStage("idle");
    }
  };

  const handleSetPrimaryMedia = async (mediaId: string) => {
    const token = await getAccessToken();
    if (!token) return;
    setErrorMessage(null);
    setNotice(null);
    setBusyMediaId(mediaId);
    try {
      await updateProductMedia(token, storeId, product.id, mediaId, {
        isPrimary: true,
      });
      setNotice("Updated primary product image.");
      await onProductChanged();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setBusyMediaId(null);
    }
  };

  const handleDeleteMedia = async (mediaId: string) => {
    const token = await getAccessToken();
    if (!token) return;
    setErrorMessage(null);
    setNotice(null);
    setBusyMediaId(mediaId);
    try {
      await deleteProductMedia(token, storeId, product.id, mediaId);
      setNotice("Removed product image.");
      await onProductChanged();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setBusyMediaId(null);
    }
  };

  const uploadLabel =
    uploadStage === "signing"
      ? "Requesting signed upload URL..."
      : uploadStage === "uploading"
        ? "Uploading image to Supabase Storage..."
        : uploadStage === "registering"
          ? "Registering image metadata..."
          : null;

  return (
    <section
      aria-label={`Manage ${product.title}`}
      className="rounded-3xl border border-[#cfe0d4] bg-white p-6 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-linen pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={
                product.status === "active"
                  ? "eco"
                  : product.status === "draft"
                    ? "warm"
                    : "neutral"
              }
            >
              {product.status === "active"
                ? "Published"
                : product.status === "draft"
                  ? "Draft"
                  : "Archived"}
            </Badge>
            <span className="font-mono text-xs text-ink-muted">
              /{product.slug} · {formatCurrency(product.basePrice, product.currency)}
            </span>
          </div>
          <h2 className="mt-1.5 font-display text-2xl font-semibold text-ink">
            {product.title}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {product.status === "active" ? (
            <Link
              href={`/products/${encodeURIComponent(product.slug)}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-linen bg-surface px-3.5 text-xs font-semibold text-ink hover:bg-surface-muted"
            >
              <ExternalLink className="h-3.5 w-3.5 text-pine" aria-hidden="true" />
              View Live
            </Link>
          ) : null}

          {canWriteCatalog ? (
            <>
              {product.status !== "active" ? (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={savingDetails}
                  onClick={() => handleStatusChange("active")}
                >
                  Publish Product
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={savingDetails}
                  onClick={() => handleStatusChange("draft")}
                >
                  Move to Draft
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={savingDetails}
                onClick={handleDeleteProduct}
              >
                <Archive className="h-3.5 w-3.5 text-[#9a3b29]" aria-hidden="true" />
                Archive / Delete
              </Button>
            </>
          ) : null}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close product editor"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-linen text-ink-secondary hover:bg-surface cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-4 flex flex-wrap gap-2 border-b border-linen pb-3">
        {(
          [
            { id: "details", label: "Details" },
            { id: "variants", label: `Variants (${product.variants.length})` },
            { id: "inventory", label: "Inventory" },
            { id: "media", label: `Images (${product.media.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              setErrorMessage(null);
              setNotice(null);
            }}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === tab.id
                ? "bg-pine text-white"
                : "bg-surface text-ink-secondary hover:bg-surface-muted hover:text-ink"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {notice ? (
        <div
          role="status"
          className="mt-4 flex items-center gap-2 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-2.5 text-xs font-medium text-pine"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-2.5 text-xs font-medium text-[#9a3b29]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {/* Tab 1: Details */}
      {activeTab === "details" ? (
        <form onSubmit={handleSaveDetails} noValidate className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-prod-title"
                className="block text-xs font-semibold text-ink uppercase"
              >
                Title
              </label>
              <Input
                id="edit-prod-title"
                value={title}
                disabled={!canWriteCatalog}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1.5"
              />
            </div>
            <div>
              <label
                htmlFor="edit-prod-slug"
                className="block text-xs font-semibold text-ink uppercase"
              >
                Slug
              </label>
              <Input
                id="edit-prod-slug"
                value={slug}
                disabled={!canWriteCatalog}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
                className="mt-1.5 font-mono"
              />
            </div>
            <div>
              <label
                htmlFor="edit-prod-price"
                className="block text-xs font-semibold text-ink uppercase"
              >
                Base Price ({product.currency})
              </label>
              <Input
                id="edit-prod-price"
                type="number"
                step="0.01"
                min="0"
                value={basePrice}
                disabled={!canWriteCatalog}
                onChange={(e) => setBasePrice(e.target.value)}
                className="mt-1.5 font-mono"
              />
            </div>
            <div>
              <label
                htmlFor="edit-prod-compare"
                className="block text-xs font-semibold text-ink uppercase"
              >
                Compare-At Price (optional)
              </label>
              <Input
                id="edit-prod-compare"
                type="number"
                step="0.01"
                min="0"
                value={compareAtPrice}
                disabled={!canWriteCatalog}
                onChange={(e) => setCompareAtPrice(e.target.value)}
                className="mt-1.5 font-mono"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-prod-desc"
              className="block text-xs font-semibold text-ink uppercase"
            >
              Description
            </label>
            <textarea
              id="edit-prod-desc"
              rows={3}
              value={description}
              disabled={!canWriteCatalog}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-linen bg-white px-4 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine"
            />
          </div>

          {categories.length > 0 ? (
            <div>
              <p className="text-xs font-semibold text-ink uppercase">
                Categories
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {categories.map((cat) => {
                  const checked = selectedCategoryIds.includes(cat.id);
                  return (
                    <label
                      key={cat.id}
                      className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium ${
                        checked
                          ? "border-pine bg-surface-sage text-pine"
                          : "border-linen bg-surface text-ink-secondary"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!canWriteCatalog}
                        onChange={() => toggleCategory(cat.id)}
                        className="accent-pine"
                      />
                      {cat.name}
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}

          {canWriteCatalog ? (
            <Button type="submit" variant="primary" disabled={savingDetails}>
              {savingDetails ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Saving...
                </>
              ) : (
                "Save Changes"
              )}
            </Button>
          ) : null}
        </form>
      ) : null}

      {/* Tab 2: Variants */}
      {activeTab === "variants" ? (
        <div className="mt-5 space-y-6">
          {product.variants.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-linen bg-surface/60 p-6 text-center text-xs text-ink-secondary">
              No variants added yet. Add a variant below to set SKU and track stock.
            </div>
          ) : (
            <ul className="space-y-3">
              {product.variants.map((variant) => {
                const busy = busyVariantId === variant.id;
                return (
                  <li
                    key={variant.id}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-linen bg-surface/50 p-4 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">
                          {variant.title}
                        </span>
                        <span className="font-mono text-xs text-ink-muted">
                          SKU: {variant.sku}
                        </span>
                        {variant.isDefault ? (
                          <Badge variant="eco">Default</Badge>
                        ) : null}
                        {!variant.isActive ? (
                          <Badge variant="neutral">Inactive</Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 font-mono text-xs text-ink-secondary">
                        Price: {formatCurrency(variant.price, product.currency)}
                        {variant.inventory
                          ? ` · Stock: ${variant.inventory.available} avail (${variant.inventory.onHand} on hand)`
                          : ""}
                      </p>
                    </div>

                    {canWriteCatalog ? (
                      <div className="flex flex-wrap gap-2">
                        {!variant.isDefault ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() =>
                              handleToggleVariantFlag(variant, {
                                isDefault: true,
                              })
                            }
                          >
                            Set Default
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            handleToggleVariantFlag(variant, {
                              isActive: !variant.isActive,
                            })
                          }
                        >
                          {variant.isActive ? "Deactivate" : "Activate"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => handleDeleteVariant(variant.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[#9a3b29]" aria-hidden="true" />
                        </Button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          {canWriteCatalog ? (
            <form
              onSubmit={handleCreateVariant}
              noValidate
              className="space-y-4 rounded-2xl border border-linen bg-surface/60 p-4"
            >
              <h3 className="flex items-center gap-2 font-display text-base font-semibold text-ink">
                <Layers className="h-4 w-4 text-pine" aria-hidden="true" />
                Add Variant
              </h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Input
                  placeholder="Title (e.g. M / Sage)"
                  value={varTitle}
                  onChange={(e) => setVarTitle(e.target.value)}
                />
                <Input
                  placeholder="SKU (e.g. SKU-01)"
                  value={varSku}
                  onChange={(e) => setVarSku(e.target.value)}
                  className="font-mono"
                />
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Price"
                  value={varPrice}
                  onChange={(e) => setVarPrice(e.target.value)}
                  className="font-mono"
                />
                <Input
                  type="number"
                  min="0"
                  placeholder="Initial Stock"
                  value={varInitialStock}
                  onChange={(e) => setVarInitialStock(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
                  <input
                    type="checkbox"
                    checked={varIsDefault}
                    onChange={(e) => setVarIsDefault(e.target.checked)}
                    className="accent-pine"
                  />
                  Set as default variant
                </label>
                <Button type="submit" size="sm" disabled={creatingVariant}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {creatingVariant ? "Adding..." : "Add Variant"}
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}

      {/* Tab 3: Inventory */}
      {activeTab === "inventory" ? (
        <div className="mt-5 space-y-5">
          {product.variants.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-linen bg-surface/60 p-6 text-center text-xs text-ink-secondary">
              Add at least one variant in the Variants tab before managing stock.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <label
                  htmlFor="inv-variant-select"
                  className="text-xs font-semibold text-ink uppercase"
                >
                  Variant:
                </label>
                <select
                  id="inv-variant-select"
                  value={activeVariantId}
                  onChange={(e) => setSelectedVariantId(e.target.value)}
                  className="h-9 rounded-full border border-linen bg-white px-4 text-xs font-semibold text-ink"
                >
                  {product.variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title} ({v.sku})
                    </option>
                  ))}
                </select>
              </div>

              {inventoryLoading ? (
                <div className="h-24 animate-pulse rounded-2xl bg-surface-muted" />
              ) : inventoryDetail ? (
                <>
                  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-2xl border border-linen bg-surface/60 p-3.5">
                      <dt className="text-[11px] font-medium text-ink-muted uppercase">
                        On Hand
                      </dt>
                      <dd className="mt-1 font-mono text-xl font-semibold text-ink">
                        {inventoryDetail.onHand}
                      </dd>
                    </div>
                    <div className="rounded-2xl border border-linen bg-surface/60 p-3.5">
                      <dt className="text-[11px] font-medium text-ink-muted uppercase">
                        Reserved
                      </dt>
                      <dd className="mt-1 font-mono text-xl font-semibold text-ink">
                        {inventoryDetail.reserved}
                      </dd>
                    </div>
                    <div className="rounded-2xl border border-linen bg-surface/60 p-3.5">
                      <dt className="text-[11px] font-medium text-ink-muted uppercase">
                        Available
                      </dt>
                      <dd className="mt-1 font-mono text-xl font-semibold text-pine">
                        {inventoryDetail.available}
                      </dd>
                    </div>
                    <div className="rounded-2xl border border-linen bg-surface/60 p-3.5">
                      <dt className="text-[11px] font-medium text-ink-muted uppercase">
                        Status
                      </dt>
                      <dd className="mt-1 text-xs font-semibold text-ink">
                        {!inventoryDetail.trackInventory
                          ? "Untracked"
                          : inventoryDetail.isLowStock
                            ? "Low Stock"
                            : "Healthy"}
                      </dd>
                    </div>
                  </dl>

                  {canWriteInventory ? (
                    <div className="grid gap-4 lg:grid-cols-2">
                      <form
                        onSubmit={handleAdjustInventory}
                        noValidate
                        className="space-y-3 rounded-2xl border border-linen bg-surface/60 p-4"
                      >
                        <h3 className="flex items-center gap-2 font-display text-base font-semibold text-ink">
                          <Boxes className="h-4 w-4 text-pine" aria-hidden="true" />
                          Adjust Stock
                        </h3>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label
                              htmlFor="inv-delta"
                              className="block text-[11px] font-semibold text-ink uppercase"
                            >
                              Delta (+/-)
                            </label>
                            <Input
                              id="inv-delta"
                              type="number"
                              value={deltaInput}
                              onChange={(e) => setDeltaInput(e.target.value)}
                              className="mt-1 h-9 font-mono"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="inv-reason"
                              className="block text-[11px] font-semibold text-ink uppercase"
                            >
                              Reason
                            </label>
                            <select
                              id="inv-reason"
                              value={adjustReason}
                              onChange={(e) =>
                                setAdjustReason(
                                  e.target.value as
                                    | "restock"
                                    | "adjustment"
                                    | "return"
                                )
                              }
                              className="mt-1 h-9 w-full rounded-xl border border-linen bg-white px-3 text-xs font-medium text-ink"
                            >
                              <option value="restock">Restock</option>
                              <option value="adjustment">Adjustment</option>
                              <option value="return">Return</option>
                            </select>
                          </div>
                        </div>
                        <Input
                          placeholder="Movement note (optional)"
                          value={adjustNote}
                          onChange={(e) => setAdjustNote(e.target.value)}
                          className="h-9"
                        />
                        <Button type="submit" size="sm" disabled={adjusting}>
                          {adjusting ? "Applying..." : "Apply Stock Change"}
                        </Button>
                      </form>

                      <div className="space-y-3 rounded-2xl border border-linen bg-surface/60 p-4">
                        <h3 className="font-display text-base font-semibold text-ink">
                          Tracking Settings
                        </h3>
                        <div>
                          <label
                            htmlFor="inv-threshold"
                            className="block text-[11px] font-semibold text-ink uppercase"
                          >
                            Low-stock threshold
                          </label>
                          <Input
                            id="inv-threshold"
                            type="number"
                            min="0"
                            value={lowThresholdInput}
                            onChange={(e) =>
                              setLowThresholdInput(e.target.value)
                            }
                            className="mt-1 h-9 font-mono"
                          />
                        </div>
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
                          <input
                            type="checkbox"
                            checked={trackInventoryInput}
                            onChange={(e) =>
                              setTrackInventoryInput(e.target.checked)
                            }
                            className="accent-pine"
                          />
                          Track inventory quantity for this variant
                        </label>
                        <div>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={savingInvSettings}
                            onClick={handleSaveInvSettings}
                          >
                            {savingInvSettings
                              ? "Saving..."
                              : "Save Inventory Settings"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {inventoryDetail.movements &&
                  inventoryDetail.movements.length > 0 ? (
                    <div className="rounded-2xl border border-linen bg-white p-4">
                      <h4 className="text-xs font-semibold text-ink uppercase">
                        Recent Stock Movements
                      </h4>
                      <ul className="mt-2 divide-y divide-linen text-xs">
                        {inventoryDetail.movements.slice(0, 6).map((m) => (
                          <li
                            key={m.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2"
                          >
                            <span>
                              <span
                                className={`font-mono font-semibold ${
                                  m.delta > 0
                                    ? "text-pine"
                                    : "text-[#9a3b29]"
                                }`}
                              >
                                {m.delta > 0 ? `+${m.delta}` : m.delta}
                              </span>{" "}
                              · {m.reason}
                              {m.note ? ` (${m.note})` : ""}
                            </span>
                            <span className="font-mono text-[11px] text-ink-muted">
                              {new Date(m.createdAt).toLocaleString()}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {/* Tab 4: Media */}
      {activeTab === "media" ? (
        <div className="mt-5 space-y-5">
          {canWriteCatalog ? (
            <div className="space-y-3 rounded-2xl border border-linen bg-surface/60 p-4">
              <h3 className="flex items-center gap-2 font-display text-base font-semibold text-ink">
                <ImagePlus className="h-4 w-4 text-pine" aria-hidden="true" />
                Upload Product Image (JPEG, PNG, WebP · max 5 MB)
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  placeholder="Alt text description (optional)"
                  value={altText}
                  onChange={(e) => setAltText(e.target.value)}
                />
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
                  <input
                    type="checkbox"
                    checked={isPrimaryUpload}
                    onChange={(e) => setIsPrimaryUpload(e.target.checked)}
                    className="accent-pine"
                  />
                  Set as primary storefront image
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={uploadStage !== "idle"}
                  onChange={handleFileUpload}
                  className="text-xs text-ink-secondary file:mr-3 file:rounded-full file:border file:border-linen file:bg-white file:px-4 file:py-2 file:text-xs file:font-semibold file:text-ink hover:file:bg-surface cursor-pointer"
                />
                {uploadLabel ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-pine">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    {uploadLabel}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}

          {product.media.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-linen bg-surface/60 p-6 text-center text-xs text-ink-secondary">
              No product images uploaded yet.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {product.media.map((img) => {
                const busy = busyMediaId === img.id;
                return (
                  <div
                    key={img.id}
                    className="overflow-hidden rounded-2xl border border-linen bg-surface/40 p-2.5"
                  >
                    <div className="relative aspect-square overflow-hidden rounded-xl bg-surface-muted">
                      <Image
                        src={img.url}
                        alt={img.altText ?? product.title}
                        fill
                        sizes="200px"
                        className="object-cover"
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-1">
                      {img.isPrimary ? (
                        <Badge variant="eco">
                          <Star className="h-3 w-3" aria-hidden="true" />
                          Primary
                        </Badge>
                      ) : canWriteCatalog ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => handleSetPrimaryMedia(img.id)}
                          className="h-7 px-2.5 text-[11px]"
                        >
                          Make Primary
                        </Button>
                      ) : (
                        <span className="text-[11px] text-ink-muted">Gallery</span>
                      )}

                      {canWriteCatalog ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDeleteMedia(img.id)}
                          aria-label="Delete image"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full text-ink-muted hover:bg-white hover:text-[#9a3b29] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
