"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Heart,
  Leaf,
  Minus,
  PackageCheck,
  Plus,
  RotateCcw,
  ShoppingBag,
  Store,
} from "lucide-react";
import { ApiClientError, getApiErrorMessage } from "@/lib/api-client";
import { getStorefrontProductBySlug } from "@/lib/api/catalog";
import {
  mapStorefrontDetailToProduct,
  mapStorefrontSummaryToProduct,
} from "@/lib/catalog-mapper";
import { formatCurrencyFromCents } from "@/lib/format";
import { getStockStatusInfo } from "@/lib/catalog";
import type { Product } from "@/types/catalog";
import { cn } from "@/lib/utils";
import { useStorefront } from "@/components/providers/storefront-provider";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProductCard } from "@/components/home/product-card";

interface ProductDetailClientProps {
  slug: string;
}

/** Interactive product detail experience backed by GET /api/v1/storefront/products/:slug. */
export function ProductDetailClient({ slug }: ProductDetailClientProps) {
  const searchParams = useSearchParams();
  const storeSlug = searchParams.get("store") ?? undefined;
  const { isWishlisted, toggleWishlist, addToBag, wishlistIds } =
    useStorefront();

  const [product, setProduct] = React.useState<Product | null>(null);
  const [relatedProducts, setRelatedProducts] = React.useState<Product[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [notFoundState, setNotFoundState] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  const [activeImageIndex, setActiveImageIndex] = React.useState(0);
  const [selectedVariantId, setSelectedVariantId] = React.useState<
    string | null
  >(null);
  const [quantity, setQuantity] = React.useState(1);
  const [justAdded, setJustAdded] = React.useState(false);
  const addedTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  React.useEffect(() => {
    return () => {
      if (addedTimerRef.current) {
        clearTimeout(addedTimerRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    let active = true;
    const controller = new AbortController();

    void Promise.resolve()
      .then(async () => {
        if (!active) return;
        setLoading(true);
        setNotFoundState(false);
        setErrorMessage(null);
        const detail = await getStorefrontProductBySlug(
          slug,
          storeSlug,
          controller.signal
        );
        if (!active) return;
        const mapped = mapStorefrontDetailToProduct(detail);
        setProduct(mapped);
        setSelectedVariantId(mapped.variantId ?? null);
        setActiveImageIndex(0);
        setQuantity(1);
        setRelatedProducts(
          detail.relatedProducts.map(mapStorefrontSummaryToProduct)
        );
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (!active) return;
        if (error instanceof ApiClientError && error.isNotFound) {
          setNotFoundState(true);
          setProduct(null);
        } else {
          setErrorMessage(getApiErrorMessage(error));
          setProduct(null);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [slug, storeSlug, reloadKey]);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div
          role="status"
          aria-label="Loading product details"
          className="grid gap-10 lg:grid-cols-12"
        >
          <div className="aspect-square animate-pulse rounded-3xl bg-surface-muted lg:col-span-6" />
          <div className="space-y-4 lg:col-span-6">
            <div className="h-5 w-32 animate-pulse rounded bg-surface-muted" />
            <div className="h-10 w-3/4 animate-pulse rounded bg-surface-muted" />
            <div className="h-8 w-40 animate-pulse rounded bg-surface-muted" />
            <div className="h-28 animate-pulse rounded-2xl bg-surface-muted" />
          </div>
        </div>
      </div>
    );
  }

  if (notFoundState) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-6 lg:px-8">
        <Badge variant="neutral">404 · Not Found</Badge>
        <h1 className="mt-4 font-display text-3xl font-semibold text-ink">
          Product not found
        </h1>
        <p className="mt-2 text-sm text-ink-secondary">
          This listing may have been unpublished, archived, or moved by its storefront.
        </p>
        <Link
          href="/products"
          className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-pine px-7 text-sm font-semibold text-white transition-colors hover:bg-pine-hover"
        >
          Browse All Products
        </Link>
      </div>
    );
  }

  if (errorMessage || !product) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-6 lg:px-8">
        <div
          role="alert"
          className="flex flex-col items-center rounded-3xl border border-[#e6cbc4] bg-[#fdf7f5] p-8"
        >
          <AlertCircle className="h-8 w-8 text-[#9a4633]" aria-hidden="true" />
          <h1 className="mt-3 font-display text-2xl font-semibold text-ink">
            Unable to load product
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            {errorMessage ?? "An unexpected error occurred."}
          </p>
          <Button
            variant="primary"
            size="sm"
            className="mt-5"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const variants = product.variants ?? [];
  const activeVariant =
    variants.find((v) => v.id === selectedVariantId) ?? variants[0] ?? null;

  const effectivePriceCents = activeVariant?.priceCents ?? product.priceCents;
  const effectiveCompareAtCents =
    activeVariant?.compareAtCents ?? product.compareAtCents;
  const effectiveAvailableStock = activeVariant
    ? activeVariant.availableStock
    : product.availableStock;
  const effectiveStockCount = activeVariant
    ? !activeVariant.inStock
      ? 0
      : activeVariant.availableStock === null
        ? 99
        : Math.max(0, activeVariant.availableStock)
    : product.stockCount;

  const productForCart: Product = {
    ...product,
    priceCents: effectivePriceCents,
    compareAtCents: effectiveCompareAtCents,
    stockCount: effectiveStockCount,
    availableStock: effectiveAvailableStock,
    variantId: activeVariant?.id ?? product.variantId,
    variantTitle: activeVariant?.title ?? product.variantTitle,
  };

  const gallery =
    product.gallery.length > 0
      ? product.gallery
      : [{ src: product.imageSrc, alt: product.imageAlt }];
  const activeImage = gallery[activeImageIndex] ?? gallery[0];
  const stockInfo = getStockStatusInfo(
    effectiveStockCount,
    effectiveAvailableStock
  );
  const saved = isWishlisted(product.id);
  const currency = product.currency ?? "INR";

  const handleAddToCart = () => {
    if (!stockInfo.available) return;
    addToBag(productForCart, quantity);
    setJustAdded(true);
    if (addedTimerRef.current) {
      clearTimeout(addedTimerRef.current);
    }
    addedTimerRef.current = setTimeout(() => {
      setJustAdded(false);
    }, 2600);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Products", href: "/products" },
          ...(product.category !== "all"
            ? [
                {
                  label: product.categoryLabel,
                  href: `/products?category=${encodeURIComponent(product.category)}`,
                },
              ]
            : []),
          { label: product.name },
        ]}
      />

      <div className="grid gap-10 lg:grid-cols-12 lg:gap-12">
        {/* Left: Product Image Gallery */}
        <section aria-label="Product image gallery" className="lg:col-span-6">
          <div className="relative aspect-square overflow-hidden rounded-3xl border border-linen bg-surface-muted">
            <Image
              src={activeImage.src}
              alt={activeImage.alt}
              fill
              priority
              sizes="(max-width: 1024px) 100vw, 50vw"
              className="object-cover"
            />
            <div className="absolute top-4 left-4 flex flex-wrap gap-2">
              <Badge variant="eco" className="bg-white/95 backdrop-blur-xs">
                <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
                {product.ecoBadge}
              </Badge>
            </div>
          </div>

          {gallery.length > 1 ? (
            <div
              role="list"
              aria-label="Product gallery thumbnails"
              className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4"
            >
              {gallery.map((image, index) => {
                const selected = index === activeImageIndex;
                return (
                  <button
                    key={`${image.src}-${index}`}
                    type="button"
                    onClick={() => setActiveImageIndex(index)}
                    aria-label={`View image ${index + 1}`}
                    aria-pressed={selected}
                    className={cn(
                      "group relative aspect-square overflow-hidden rounded-2xl border bg-surface-muted transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer",
                      selected
                        ? "border-pine ring-2 ring-pine/30"
                        : "border-linen hover:border-[#cfc7b8]"
                    )}
                  >
                    <Image
                      src={image.src}
                      alt={image.alt}
                      fill
                      sizes="140px"
                      className="object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>

        {/* Right: Product Info, Variants, Stock, Actions & Seller Card */}
        <section className="lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href={
                product.category !== "all"
                  ? `/products?category=${encodeURIComponent(product.category)}`
                  : "/products"
              }
              className="text-xs font-semibold tracking-[0.12em] text-pine uppercase hover:underline"
            >
              {product.categoryLabel}
            </Link>

            {activeVariant ? (
              <span className="font-mono text-xs text-ink-muted">
                SKU: {activeVariant.sku}
              </span>
            ) : null}
          </div>

          <h1 className="mt-2.5 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            {product.name}
          </h1>

          <div className="mt-4 flex items-baseline gap-3">
            <span className="font-mono text-2xl font-semibold text-ink sm:text-3xl">
              {formatCurrencyFromCents(effectivePriceCents, currency)}
            </span>
            {effectiveCompareAtCents ? (
              <span className="font-mono text-base text-ink-muted line-through">
                {formatCurrencyFromCents(effectiveCompareAtCents, currency)}
              </span>
            ) : null}
          </div>

          <p className="mt-4 text-base leading-relaxed text-ink-secondary">
            {product.description}
          </p>

          {/* Variant Selector */}
          {variants.length > 0 ? (
            <div className="mt-6">
              <p className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
                Select Option
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {variants.map((variant) => {
                  const isSelected = variant.id === activeVariant?.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => {
                        setSelectedVariantId(variant.id);
                        setQuantity(1);
                      }}
                      aria-pressed={isSelected}
                      className={cn(
                        "rounded-full border px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer",
                        isSelected
                          ? "border-pine bg-surface-sage text-pine"
                          : "border-linen bg-white text-ink-secondary hover:border-[#cfc7b8] hover:text-ink"
                      )}
                    >
                      {variant.title} ·{" "}
                      <span className="font-mono">
                        {formatCurrencyFromCents(variant.priceCents, currency)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Stock Availability Indicator */}
          <div className="mt-6">
            <div
              role="status"
              className={cn(
                "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold",
                stockInfo.tone === "in-stock" &&
                  "border-[#cfe0d4] bg-surface-sage text-pine",
                stockInfo.tone === "low-stock" &&
                  "border-[#ebd9c1] bg-[#faf3e8] text-[#7c4d20]",
                stockInfo.tone === "out-of-stock" &&
                  "border-[#e6cbc4] bg-[#fdf7f5] text-[#9a3b29]"
              )}
            >
              <PackageCheck className="h-4 w-4" aria-hidden="true" />
              {stockInfo.label}
            </div>
          </div>

          {/* Quantity Selector + Cart & Wishlist Actions */}
          <div className="mt-6 flex flex-col gap-3 border-y border-linen py-6 sm:flex-row sm:items-center">
            <div className="inline-flex h-12 items-center self-start rounded-full border border-linen bg-surface px-1.5">
              <button
                type="button"
                disabled={!stockInfo.available || quantity <= 1}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                aria-label="Decrease quantity"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink transition-colors hover:bg-white disabled:opacity-40 cursor-pointer"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span
                aria-label="Selected quantity"
                className="min-w-10 text-center font-mono text-sm font-semibold text-ink"
              >
                {stockInfo.available ? quantity : 0}
              </span>
              <button
                type="button"
                disabled={
                  !stockInfo.available || quantity >= effectiveStockCount
                }
                onClick={() =>
                  setQuantity((q) => Math.min(effectiveStockCount, q + 1))
                }
                aria-label="Increase quantity"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink transition-colors hover:bg-white disabled:opacity-40 cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <Button
              variant="primary"
              size="lg"
              disabled={!stockInfo.available}
              onClick={handleAddToCart}
              className="flex-1"
            >
              {!stockInfo.available ? (
                "Currently Out of Stock"
              ) : justAdded ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Added to Cart
                </>
              ) : (
                <>
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                  Add to Cart
                </>
              )}
            </Button>

            <Button
              variant={saved ? "secondary" : "outline"}
              size="lg"
              onClick={() => toggleWishlist(productForCart)}
              aria-pressed={saved}
              aria-label={saved ? "Remove from wishlist" : "Add to wishlist"}
              className="sm:px-5"
            >
              <Heart
                className={cn("h-4 w-4", saved && "fill-pine text-pine")}
                aria-hidden="true"
              />
              <span>{saved ? "Saved" : "Wishlist"}</span>
            </Button>
          </div>

          {justAdded ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs">
              <span className="font-medium text-pine">
                Added {quantity} × {product.name} to your cart.
              </span>
              <Link
                href="/cart"
                className="font-semibold text-pine underline underline-offset-4 hover:text-pine-hover"
              >
                Go to Shopping Cart
              </Link>
            </div>
          ) : null}

          {/* Seller Information Card */}
          <div className="mt-6 rounded-2xl border border-linen bg-surface/75 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-sage text-pine">
                  <Store className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-xs font-medium text-ink-muted">
                    Independent StoreSide Merchant
                  </p>
                  <p className="font-display text-lg font-semibold text-ink">
                    {product.storeSlug ? (
                      <Link
                        href={`/stores/${encodeURIComponent(product.storeSlug)}`}
                        className="hover:text-pine hover:underline"
                      >
                        {product.storeName}
                      </Link>
                    ) : (
                      product.storeName
                    )}{" "}
                    <span className="font-mono text-xs font-normal text-ink-muted">
                      {product.storeHandle}
                    </span>
                  </p>
                </div>
              </div>
              <Badge variant="eco">{product.storeEcoPledge}</Badge>
            </div>
          </div>

          {/* Sustainability / Highlights */}
          {product.sustainabilityHighlights.length > 0 ? (
            <div className="mt-6 space-y-3">
              <h2 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
                Listing Details
              </h2>
              <ul className="space-y-2">
                {product.sustainabilityHighlights.map((highlight) => (
                  <li
                    key={highlight}
                    className="flex items-start gap-2.5 text-sm text-ink-secondary"
                  >
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-pine"
                      aria-hidden="true"
                    />
                    <span>{highlight}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Specifications */}
          {product.specs.length > 0 ? (
            <dl className="mt-6 divide-y divide-linen rounded-2xl border border-linen bg-white">
              {product.specs.map((spec) => (
                <div
                  key={spec.label}
                  className="flex flex-col justify-between gap-1 px-4 py-3 text-sm sm:flex-row sm:items-center"
                >
                  <dt className="font-medium text-ink-muted">{spec.label}</dt>
                  <dd className="font-medium text-ink">{spec.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </section>
      </div>

      {/* Related Products Section */}
      {relatedProducts.length > 0 ? (
        <section
          aria-labelledby="related-products-heading"
          className="mt-16 border-t border-linen pt-12 sm:mt-20 sm:pt-14"
        >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-semibold tracking-[0.14em] text-pine uppercase">
                You May Also Appreciate
              </p>
              <h2
                id="related-products-heading"
                className="mt-1.5 font-display text-2xl font-semibold text-ink sm:text-3xl"
              >
                Related independent goods
              </h2>
            </div>
            <Link
              href="/products"
              className="text-sm font-semibold text-pine underline decoration-pine/30 underline-offset-4 hover:text-pine-hover"
            >
              Browse full catalog
            </Link>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {relatedProducts.map((related) => (
              <ProductCard
                key={related.id}
                product={related}
                isWishlisted={wishlistIds.includes(related.id)}
                onToggleWishlist={toggleWishlist}
                onAddToBag={(item) => addToBag(item, 1)}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
