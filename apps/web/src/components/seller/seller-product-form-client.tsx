"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, ImageIcon, Save } from "lucide-react";
import { useSeller } from "@/components/providers/seller-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  SELLER_CATEGORY_OPTIONS,
  SELLER_IMAGE_PRESETS,
} from "@/data/seller";
import { validateSellerProductForm } from "@/lib/seller";
import type {
  SellerProduct,
  SellerProductCategory,
  SellerProductFormErrors,
  SellerProductFormValues,
  SellerProductStatus,
} from "@/types/seller";

interface SellerProductFormClientProps {
  mode: "create" | "edit";
  initialProduct?: SellerProduct;
}

function buildInitialValues(
  mode: "create" | "edit",
  initialProduct?: SellerProduct,
): SellerProductFormValues {
  if (mode === "edit" && initialProduct) {
    return {
      name: initialProduct.name,
      sku: initialProduct.sku,
      category: initialProduct.category,
      price: (initialProduct.priceCents / 100).toFixed(2),
      compareAtPrice: initialProduct.compareAtCents
        ? (initialProduct.compareAtCents / 100).toFixed(2)
        : "",
      stockCount: String(initialProduct.stockCount),
      status: initialProduct.status,
      shortDescription: initialProduct.shortDescription,
      description: initialProduct.description,
      materialNote: initialProduct.materialNote,
      ecoBadge: initialProduct.ecoBadge,
      imageSrc: initialProduct.imageSrc,
    };
  }

  return {
    name: "",
    sku: "",
    category: "tableware",
    price: "",
    compareAtPrice: "",
    stockCount: "10",
    status: "published",
    shortDescription: "",
    description: "",
    materialNote: "Small-batch sustainable craft",
    ecoBadge: "Plastic-free studio",
    imageSrc: SELLER_IMAGE_PRESETS[0]?.src ?? "/images/product-ceramic.jpg",
  };
}

export function SellerProductFormClient({
  mode,
  initialProduct,
}: SellerProductFormClientProps) {
  const router = useRouter();
  const { activeStore, addSellerProduct, updateSellerProduct } = useSeller();

  const [values, setValues] = React.useState<SellerProductFormValues>(() =>
    buildInitialValues(mode, initialProduct),
  );
  const [errors, setErrors] = React.useState<SellerProductFormErrors>({});
  const [savedNotice, setSavedNotice] = React.useState<string | null>(null);

  const handleFieldChange = <K extends keyof SellerProductFormValues>(
    field: K,
    nextValue: SellerProductFormValues[K],
  ) => {
    setValues((prev) => ({ ...prev, [field]: nextValue }));
    if (field in errors) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    setSavedNotice(null);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationErrors = validateSellerProductForm(values);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    if (mode === "create") {
      addSellerProduct(values);
      router.push("/seller/products");
      return;
    }

    if (initialProduct) {
      updateSellerProduct(initialProduct.id, values);
      setSavedNotice("Changes saved to your local demo catalog.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-linen bg-white p-6 shadow-xs">
        <div>
          <Link
            href="/seller/products"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-pine hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Products
          </Link>
          <h1 className="mt-2 font-display text-2xl font-semibold text-ink">
            {mode === "create"
              ? `Add Product to ${activeStore.name}`
              : `Edit ${initialProduct?.name ?? "Product"}`}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Changes update your demo seller catalog in this browser.
          </p>
        </div>

        <Badge variant="neutral">Demo Catalog Form</Badge>
      </div>

      {savedNotice && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-linen bg-surface-sage/80 px-4 py-3 text-sm text-pine">
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4" />
            {savedNotice}
          </span>
          <Link
            href="/seller/products"
            className="text-xs font-semibold underline"
          >
            Return to product list
          </Link>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        className="grid grid-cols-1 gap-6 lg:grid-cols-3"
      >
        {/* Main Form Fields */}
        <div className="space-y-5 rounded-3xl border border-linen bg-white p-6 shadow-xs lg:col-span-2">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="product-name"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Product Name *
              </label>
              <Input
                id="product-name"
                value={values.name}
                onChange={(e) => handleFieldChange("name", e.target.value)}
                placeholder="e.g. Fluted Stoneware Carafe"
                aria-invalid={Boolean(errors.name)}
              />
              {errors.name && (
                <p className="mt-1 text-xs text-amber-warm">{errors.name}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="product-sku"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                SKU Code *
              </label>
              <Input
                id="product-sku"
                value={values.sku}
                onChange={(e) => handleFieldChange("sku", e.target.value)}
                placeholder="SS-HK-005"
                className="font-mono uppercase"
                aria-invalid={Boolean(errors.sku)}
              />
              {errors.sku && (
                <p className="mt-1 text-xs text-amber-warm">{errors.sku}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="product-category"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Category
              </label>
              <select
                id="product-category"
                value={values.category}
                onChange={(e) =>
                  handleFieldChange(
                    "category",
                    e.target.value as SellerProductCategory,
                  )
                }
                className="h-11 w-full rounded-xl border border-linen bg-white px-3.5 text-sm text-ink focus:border-pine focus:outline-none"
              >
                {SELLER_CATEGORY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="product-price"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Price (USD) *
              </label>
              <Input
                id="product-price"
                type="number"
                step="0.01"
                min="0"
                value={values.price}
                onChange={(e) => handleFieldChange("price", e.target.value)}
                placeholder="64.00"
                aria-invalid={Boolean(errors.price)}
              />
              {errors.price && (
                <p className="mt-1 text-xs text-amber-warm">{errors.price}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="product-compare-price"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Compare-at Price (Optional)
              </label>
              <Input
                id="product-compare-price"
                type="number"
                step="0.01"
                min="0"
                value={values.compareAtPrice}
                onChange={(e) =>
                  handleFieldChange("compareAtPrice", e.target.value)
                }
                placeholder="76.00"
                aria-invalid={Boolean(errors.compareAtPrice)}
              />
              {errors.compareAtPrice && (
                <p className="mt-1 text-xs text-amber-warm">
                  {errors.compareAtPrice}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="product-stock"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Stock Quantity *
              </label>
              <Input
                id="product-stock"
                type="number"
                min="0"
                step="1"
                value={values.stockCount}
                onChange={(e) =>
                  handleFieldChange("stockCount", e.target.value)
                }
                aria-invalid={Boolean(errors.stockCount)}
              />
              {errors.stockCount && (
                <p className="mt-1 text-xs text-amber-warm">
                  {errors.stockCount}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="product-status"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Listing Status
              </label>
              <select
                id="product-status"
                value={values.status}
                onChange={(e) =>
                  handleFieldChange(
                    "status",
                    e.target.value as SellerProductStatus,
                  )
                }
                className="h-11 w-full rounded-xl border border-linen bg-white px-3.5 text-sm text-ink focus:border-pine focus:outline-none"
              >
                <option value="published">Published</option>
                <option value="draft">Draft</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="product-material"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Material Note
              </label>
              <Input
                id="product-material"
                value={values.materialNote}
                onChange={(e) =>
                  handleFieldChange("materialNote", e.target.value)
                }
                placeholder="Reclaimed stoneware clay"
              />
            </div>

            <div>
              <label
                htmlFor="product-eco-badge"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Sustainability Badge
              </label>
              <Input
                id="product-eco-badge"
                value={values.ecoBadge}
                onChange={(e) => handleFieldChange("ecoBadge", e.target.value)}
                placeholder="Zero-waste packaging"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="product-short-desc"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Short Description *
              </label>
              <Input
                id="product-short-desc"
                value={values.shortDescription}
                onChange={(e) =>
                  handleFieldChange("shortDescription", e.target.value)
                }
                placeholder="One-line highlight shown in product cards..."
                aria-invalid={Boolean(errors.shortDescription)}
              />
              {errors.shortDescription && (
                <p className="mt-1 text-xs text-amber-warm">
                  {errors.shortDescription}
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="product-description"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Full Description *
              </label>
              <textarea
                id="product-description"
                rows={4}
                value={values.description}
                onChange={(e) =>
                  handleFieldChange("description", e.target.value)
                }
                placeholder="Describe craftsmanship, dimensions, and sustainable materials..."
                className="w-full rounded-xl border border-linen bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-pine focus:outline-none"
                aria-invalid={Boolean(errors.description)}
              />
              {errors.description && (
                <p className="mt-1 text-xs text-amber-warm">
                  {errors.description}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Image Preview & Actions Sidebar */}
        <div className="space-y-5">
          <div className="rounded-3xl border border-linen bg-white p-6 shadow-xs">
            <h2 className="font-display text-base font-semibold text-ink">
              Product Media Preview
            </h2>
            <p className="mt-1 text-xs text-ink-muted">
              Choose a StoreSide studio asset or provide an image URL.
            </p>

            <div className="mt-4 overflow-hidden rounded-2xl border border-linen bg-surface">
              {values.imageSrc ? (
                /* Raw <img> is intentional here for live user-typed URL/path preview without crashing next/image on partial URLs */
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={values.imageSrc}
                  alt={values.name || "Product preview"}
                  className="aspect-square w-full object-cover"
                />
              ) : (
                <div className="flex aspect-square items-center justify-center text-ink-muted">
                  <ImageIcon className="h-8 w-8" />
                </div>
              )}
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="product-image-preset"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  Studio Image Preset
                </label>
                <select
                  id="product-image-preset"
                  value={values.imageSrc}
                  onChange={(e) =>
                    handleFieldChange("imageSrc", e.target.value)
                  }
                  className="h-10 w-full rounded-xl border border-linen bg-white px-3 text-xs text-ink focus:border-pine focus:outline-none"
                >
                  {SELLER_IMAGE_PRESETS.map((preset) => (
                    <option key={preset.src} value={preset.src}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="product-image-url"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  Image Path / URL *
                </label>
                <Input
                  id="product-image-url"
                  value={values.imageSrc}
                  onChange={(e) =>
                    handleFieldChange("imageSrc", e.target.value)
                  }
                  placeholder="/images/product-ceramic.jpg"
                  className="text-xs"
                  aria-invalid={Boolean(errors.imageSrc)}
                />
                {errors.imageSrc && (
                  <p className="mt-1 text-xs text-amber-warm">
                    {errors.imageSrc}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-linen bg-white p-6 shadow-xs">
            <div className="flex flex-col gap-2.5">
              <Button type="submit" size="lg" className="w-full gap-2">
                <Save className="h-4 w-4" />
                {mode === "create" ? "Create Demo Product" : "Save Changes"}
              </Button>
              <Link
                href="/seller/products"
                className="inline-flex h-11 w-full items-center justify-center rounded-full border border-linen bg-white text-sm font-medium text-ink transition-colors hover:bg-surface"
              >
                Cancel
              </Link>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}

export function SellerProductEditLoader({ productId }: { productId: string }) {
  const { activeStoreProducts, activeStore } = useSeller();
  const product = activeStoreProducts.find((item) => item.id === productId);

  if (!product) {
    return (
      <div className="rounded-3xl border border-linen bg-white p-8 text-center shadow-xs">
        <h1 className="font-display text-xl font-semibold text-ink">
          Product not found in {activeStore.name}
        </h1>
        <p className="mt-2 text-sm text-ink-secondary">
          This SKU may belong to another demo seller or was removed from local
          storage.
        </p>
        <div className="mt-5">
          <Link
            href="/seller/products"
            className="inline-flex h-10 items-center gap-2 rounded-full bg-pine px-5 text-sm font-medium text-white hover:bg-pine-hover"
          >
            Back to Products
          </Link>
        </div>
      </div>
    );
  }

  return (
    <SellerProductFormClient
      key={product.id}
      mode="edit"
      initialProduct={product}
    />
  );
}
