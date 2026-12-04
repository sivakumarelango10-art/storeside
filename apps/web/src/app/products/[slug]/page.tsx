import { Suspense } from "react";
import type { Metadata } from "next";
import { ProductDetailClient } from "@/components/products/product-detail-client";

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const readableTitle = slug
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

  return {
    title: readableTitle || "Product Details",
    description:
      "Inspect product variants, stock availability, and independent store details on StoreSide.",
  };
}

function ProductDetailFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="grid gap-10 lg:grid-cols-12">
        <div className="aspect-square animate-pulse rounded-3xl bg-surface-muted lg:col-span-6" />
        <div className="space-y-4 lg:col-span-6">
          <div className="h-5 w-32 animate-pulse rounded bg-surface-muted" />
          <div className="h-10 w-3/4 animate-pulse rounded bg-surface-muted" />
          <div className="h-28 animate-pulse rounded-2xl bg-surface-muted" />
        </div>
      </div>
    </div>
  );
}

async function ProductDetailLoader({ params }: ProductPageProps) {
  const { slug } = await params;
  return <ProductDetailClient key={slug} slug={slug} />;
}

/** Dynamic product detail route (/products/[slug]). */
export default function ProductDetailPage({ params }: ProductPageProps) {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <Suspense fallback={<ProductDetailFallback />}>
        <ProductDetailLoader params={params} />
      </Suspense>
    </main>
  );
}
