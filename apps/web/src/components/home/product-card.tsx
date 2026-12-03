"use client";

import Image from "next/image";
import { Heart, Leaf, Plus, Star } from "lucide-react";
import type { DemoProduct } from "@/data/homepage";
import { formatCurrencyFromCents } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface ProductCardProps {
  product: DemoProduct;
  isWishlisted: boolean;
  onToggleWishlist: (productId: string) => void;
  onAddToBag: (product: DemoProduct) => void;
}

/** Accessible storefront product card with eco badge, store attribution, and quick actions. */
export function ProductCard({
  product,
  isWishlisted,
  onToggleWishlist,
  onAddToBag,
}: ProductCardProps) {
  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-linen bg-white transition-all duration-200 hover:-translate-y-0.5 hover:border-[#cfc7b8] hover:shadow-md">
      <div className="relative aspect-square overflow-hidden bg-surface-muted">
        <Image
          src={product.imageSrc}
          alt={product.imageAlt}
          fill
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
          className="object-cover transition-transform duration-500 group-hover:scale-[1.04]"
        />

        <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
          <Badge variant="eco" className="bg-white/92 backdrop-blur-xs">
            <Leaf className="h-3 w-3" aria-hidden="true" />
            {product.ecoBadge}
          </Badge>
          {product.isNew ? (
            <Badge variant="warm" className="bg-[#faf3e8]/95 backdrop-blur-xs">
              New Batch
            </Badge>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => onToggleWishlist(product.id)}
          aria-pressed={isWishlisted}
          aria-label={
            isWishlisted
              ? `Remove ${product.name} from favorites`
              : `Save ${product.name} to favorites`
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
              by {product.storeName}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 font-medium text-ink">
              <Star
                className="h-3.5 w-3.5 fill-amber-warm text-amber-warm"
                aria-hidden="true"
              />
              {product.rating}
              <span className="text-ink-muted">({product.reviewCount})</span>
            </span>
          </div>

          <h3 className="mt-1.5 font-display text-lg font-semibold leading-snug text-ink">
            {product.name}
          </h3>

          <p className="mt-1 text-xs text-ink-secondary">
            {product.materialNote} · {product.storeLocation}
          </p>
        </div>

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-linen pt-4">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-base font-semibold text-ink">
              {formatCurrencyFromCents(product.priceCents)}
            </span>
            {product.compareAtCents ? (
              <span className="font-mono text-xs text-ink-muted line-through">
                {formatCurrencyFromCents(product.compareAtCents)}
              </span>
            ) : null}
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => onAddToBag(product)}
            aria-label={`Add ${product.name} to preview bag`}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add to Bag
          </Button>
        </div>
      </div>
    </article>
  );
}
