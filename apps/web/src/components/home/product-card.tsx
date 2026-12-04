"use client";

import Image from "next/image";
import Link from "next/link";
import { Heart, Leaf, Plus, Star } from "lucide-react";
import type { Product } from "@/types/catalog";
import { formatCurrencyFromCents } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface ProductCardProps {
  product: Product;
  isWishlisted: boolean;
  onToggleWishlist: (product: Product) => void;
  onAddToBag: (product: Product) => void;
}

/** Accessible storefront product card linking to /products/[slug] with wishlist and cart actions. */
export function ProductCard({
  product,
  isWishlisted,
  onToggleWishlist,
  onAddToBag,
}: ProductCardProps) {
  const isOutOfStock = product.stockCount <= 0;

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-linen bg-white transition-all duration-200 hover:-translate-y-0.5 hover:border-[#cfc7b8] hover:shadow-md">
      <div className="relative aspect-square overflow-hidden bg-surface-muted">
        <Link
          href={`/products/${product.slug}`}
          aria-label={`View details for ${product.name}`}
          className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-pine"
        >
          <Image
            src={product.imageSrc}
            alt={product.imageAlt}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="object-cover transition-transform duration-500 group-hover:scale-[1.04]"
          />
        </Link>

        <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-1.5">
          <Badge variant="eco" className="bg-white/92 backdrop-blur-xs">
            <Leaf className="h-3 w-3" aria-hidden="true" />
            {product.ecoBadge}
          </Badge>
          {product.isNew ? (
            <Badge variant="warm" className="bg-[#faf3e8]/95 backdrop-blur-xs">
              New Batch
            </Badge>
          ) : null}
          {isOutOfStock ? (
            <Badge variant="neutral" className="bg-white/95 text-ink">
              Sold Out
            </Badge>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => onToggleWishlist(product)}
          aria-pressed={isWishlisted}
          aria-label={
            isWishlisted
              ? `Remove ${product.name} from wishlist`
              : `Save ${product.name} to wishlist`
          }
          className={cn(
            "absolute top-3 right-3 inline-flex h-9 w-9 items-center justify-center rounded-full border bg-white/92 backdrop-blur-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer",
            isWishlisted
              ? "border-pine text-pine"
              : "border-linen text-ink-secondary hover:text-ink"
          )}
        >
          <Heart
            className={cn("h-4 w-4", isWishlisted && "fill-pine")}
            aria-hidden="true"
          />
        </button>
      </div>

      <div className="flex flex-1 flex-col justify-between p-5">
        <div>
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span className="truncate font-medium text-pine">
              {product.categoryLabel}
            </span>
            {product.reviewCount > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-1 font-medium text-ink">
                <Star
                  className="h-3.5 w-3.5 fill-amber-warm text-amber-warm"
                  aria-hidden="true"
                />
                {product.rating}
                <span className="text-ink-muted">({product.reviewCount})</span>
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-pine">
                {product.currency ?? "INR"}
              </span>
            )}
          </div>

          <h3 className="mt-1.5 font-display text-lg font-semibold leading-snug text-ink">
            <Link
              href={`/products/${product.slug}${product.storeSlug ? `?store=${encodeURIComponent(product.storeSlug)}` : ""}`}
              className="transition-colors hover:text-pine focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine"
            >
              {product.name}
            </Link>
          </h3>

          <p className="mt-1 text-xs text-ink-secondary">
            by{" "}
            {product.storeSlug ? (
              <Link
                href={`/stores/${encodeURIComponent(product.storeSlug)}`}
                className="font-medium text-ink hover:text-pine hover:underline"
              >
                {product.storeName}
              </Link>
            ) : (
              product.storeName
            )}{" "}
            · {product.materialNote}
          </p>
        </div>

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-linen pt-4">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-base font-semibold text-ink">
              {formatCurrencyFromCents(
                product.priceCents,
                product.currency ?? "INR"
              )}
            </span>
            {product.compareAtCents ? (
              <span className="font-mono text-xs text-ink-muted line-through">
                {formatCurrencyFromCents(
                  product.compareAtCents,
                  product.currency ?? "INR"
                )}
              </span>
            ) : null}
          </div>

          <Button
            variant="secondary"
            size="sm"
            disabled={isOutOfStock}
            onClick={() => onAddToBag(product)}
            aria-label={
              isOutOfStock
                ? `${product.name} is out of stock`
                : `Add ${product.name} to cart`
            }
          >
            {isOutOfStock ? (
              "Out of Stock"
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add to Cart
              </>
            )}
          </Button>
        </div>
      </div>
    </article>
  );
}
