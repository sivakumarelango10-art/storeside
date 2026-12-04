"use client";

import Link from "next/link";
import { ArrowLeft, Heart, ShoppingBag } from "lucide-react";
import { useStorefront } from "@/components/providers/storefront-provider";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { ProductCard } from "@/components/home/product-card";

/** Saved wishlist page persisted during the browser session. */
export function WishlistPageClient() {
  const {
    isHydrated,
    wishlistProducts,
    wishlistIds,
    toggleWishlist,
    clearWishlist,
    addToBag,
  } = useStorefront();

  const handleMoveAllToCart = () => {
    for (const product of wishlistProducts) {
      if (product.stockCount > 0) {
        addToBag(product, 1);
      }
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Saved Wishlist" },
        ]}
      />

      <div className="flex flex-col justify-between gap-4 border-b border-linen pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            Saved Wishlist
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            {!isHydrated
              ? "Loading your saved favorites..."
              : `${wishlistProducts.length} ${wishlistProducts.length === 1 ? "piece" : "pieces"} saved for this browser session`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isHydrated && wishlistProducts.length > 0 ? (
            <>
              <Button variant="outline" size="sm" onClick={clearWishlist}>
                Clear Wishlist
              </Button>
              <Button variant="primary" size="sm" onClick={handleMoveAllToCart}>
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                Add Available to Cart
              </Button>
            </>
          ) : (
            <Link
              href="/products"
              className="inline-flex items-center gap-2 text-sm font-semibold text-pine hover:text-pine-hover"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Browse Products
            </Link>
          )}
        </div>
      </div>

      {!isHydrated ? (
        <div
          role="status"
          aria-label="Loading saved wishlist"
          className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
        >
          {[1, 2, 3].map((slot) => (
            <div
              key={slot}
              className="h-80 animate-pulse rounded-2xl border border-linen bg-surface"
            />
          ))}
        </div>
      ) : wishlistProducts.length === 0 ? (
        <div className="mt-10 flex flex-col items-center justify-center rounded-3xl border border-dashed border-linen bg-surface/65 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-sage text-pine">
            <Heart className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-2xl font-semibold text-ink">
            No saved favorites yet
          </h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-secondary">
            Tap the heart icon on any StoreSide piece to keep track of items you
            want to revisit or add to your cart later.
          </p>
          <Link
            href="/products"
            className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-pine px-7 text-sm font-semibold text-white transition-colors hover:bg-pine-hover"
          >
            Explore All Products
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {wishlistProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              isWishlisted={wishlistIds.includes(product.id)}
              onToggleWishlist={toggleWishlist}
              onAddToBag={(item) => addToBag(item, 1)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
