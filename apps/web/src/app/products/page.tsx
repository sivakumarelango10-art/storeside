import { Suspense } from "react";
import type { Metadata } from "next";
import { ProductsCatalogClient } from "@/components/products/products-catalog-client";

export const metadata: Metadata = {
  title: "All Products",
  description:
    "Browse handcrafted ceramics, organic textiles, botanical care, everyday carry, workspace wood, and tea essentials from independent StoreSide sellers.",
};

function ProductsCatalogFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-8 w-48 animate-pulse rounded bg-surface-muted" />
      <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3, 4, 5, 6].map((slot) => (
          <div
            key={slot}
            className="overflow-hidden rounded-2xl border border-linen bg-white p-4"
          >
            <div className="aspect-square animate-pulse rounded-xl bg-surface-muted" />
            <div className="mt-4 h-4 w-1/3 animate-pulse rounded bg-surface-muted" />
            <div className="mt-2 h-5 w-3/4 animate-pulse rounded bg-surface-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Product listing route (/products) wrapped in Suspense for URL query param filtering. */
export default function ProductsPage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <Suspense fallback={<ProductsCatalogFallback />}>
        <ProductsCatalogClient />
      </Suspense>
    </main>
  );
}
