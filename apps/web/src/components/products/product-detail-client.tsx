"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Check,
  CheckCircle2,
  Heart,
  Leaf,
  MapPin,
  Minus,
  PackageCheck,
  Plus,
  ShoppingBag,
  Star,
  Store,
} from "lucide-react";
import { formatCurrencyFromCents } from "@/lib/format";
import { getStockStatusInfo } from "@/lib/catalog";
import { getStoreSlugByName } from "@/data/stores";
import type { Product } from "@/types/catalog";
import { cn } from "@/lib/utils";
import { useStorefront } from "@/components/providers/storefront-provider";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProductCard } from "@/components/home/product-card";

interface ProductDetailClientProps {
  product: Product;
  relatedProducts: readonly Product[];
}

/** Interactive product detail experience with gallery, stock status, quantity selector, cart, and wishlist. */
export function ProductDetailClient({
  product,
  relatedProducts,
}: ProductDetailClientProps) {
  const { isWishlisted, toggleWishlist, addToBag, wishlistIds } =
    useStorefront();

  const [activeImageIndex, setActiveImageIndex] = React.useState(0);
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

  const gallery =
    product.gallery.length > 0
      ? product.gallery
      : [{ src: product.imageSrc, alt: product.imageAlt }];
  const activeImage = gallery[activeImageIndex] ?? gallery[0];
  const stockInfo = getStockStatusInfo(product.stockCount);
  const saved = isWishlisted(product.id);

  const handleAddToCart = () => {
    if (!stockInfo.available) return;
    addToBag(product, quantity);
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
          {
            label: product.categoryLabel,
            href: `/products?category=${product.category}`,
          },
          { label: product.name },
        ]}
      />

      <div className="grid gap-10 lg:grid-cols-12 lg:gap-12">
        {/* Left: Product Image Gallery */}
        <section
          aria-label="Product image gallery"
          className="lg:col-span-6"
        >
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
              {product.isNew ? (
                <Badge variant="warm" className="bg-[#faf3e8]/95 backdrop-blur-xs">
                  New Studio Batch
                </Badge>
              ) : null}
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
                    aria-label={`View image ${index + 1}${image.label ? `: ${image.label}` : ""}`}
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
                    {image.label ? (
                      <span className="absolute right-1.5 bottom-1.5 left-1.5 truncate rounded-full bg-white/90 px-2 py-0.5 text-center text-[10px] font-semibold text-ink">
                        {image.label}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>

        {/* Right: Product Info, Stock, Actions & Seller Card */}
        <section className="lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href={`/products?category=${product.category}`}
              className="text-xs font-semibold tracking-[0.12em] text-pine uppercase hover:underline"
            >
              {product.categoryLabel}
            </Link>

            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-ink">
              <Star
                className="h-4 w-4 fill-amber-warm text-amber-warm"
                aria-hidden="true"
              />
              {product.rating}
              <span className="text-ink-muted">
                ({product.reviewCount} reviews)
              </span>
            </span>
          </div>

          <h1 className="mt-2.5 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            {product.name}
          </h1>

          <div className="mt-4 flex items-baseline gap-3">
            <span className="font-mono text-2xl font-semibold text-ink sm:text-3xl">
              {formatCurrencyFromCents(product.priceCents)}
            </span>
            {product.compareAtCents ? (
              <span className="font-mono text-base text-ink-muted line-through">
                {formatCurrencyFromCents(product.compareAtCents)}
              </span>
            ) : null}
          </div>

          <p className="mt-4 text-base leading-relaxed text-ink-secondary">
            {product.description}
          </p>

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
                  !stockInfo.available || quantity >= product.stockCount
                }
                onClick={() =>
                  setQuantity((q) => Math.min(product.stockCount, q + 1))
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
              onClick={() => toggleWishlist(product.id)}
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
                    {getStoreSlugByName(product.storeName) ? (
                      <Link
                        href={`/store/${getStoreSlugByName(product.storeName)}`}
                        className="underline decoration-pine/30 underline-offset-4 transition-colors hover:text-pine"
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
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-secondary">
                    <MapPin
                      className="h-3.5 w-3.5 text-pine"
                      aria-hidden="true"
                    />
                    Fulfilled directly from {product.storeLocation}
                  </p>
                </div>
              </div>
              <Badge variant="eco">{product.storeEcoPledge}</Badge>
            </div>
          </div>

          {/* Sustainability Highlights */}
          <div className="mt-6 space-y-3">
            <h2 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
              Eco &amp; Material Details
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

          {/* Specifications */}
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
              href={`/products?category=${product.category}`}
              className="text-sm font-semibold text-pine underline decoration-pine/30 underline-offset-4 hover:text-pine-hover"
            >
              View all in {product.categoryLabel}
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
