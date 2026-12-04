import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getAllProducts,
  getProductBySlug,
  getRelatedProducts,
} from "@/data/catalog";
import { ProductDetailClient } from "@/components/products/product-detail-client";

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return getAllProducts().map((product) => ({
    slug: product.slug,
  }));
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = getProductBySlug(slug);

  if (!product) {
    return {
      title: "Product Not Found",
      description: "The requested product could not be found on StoreSide.",
    };
  }

  return {
    title: product.name,
    description: `${product.shortDescription} Crafted by ${product.storeName} in ${product.storeLocation}.`,
  };
}

/** Dynamic product detail route (/products/[slug]). */
export default async function ProductDetailPage({ params }: ProductPageProps) {
  const { slug } = await params;
  const product = getProductBySlug(slug);

  if (!product) {
    notFound();
  }

  const relatedProducts = getRelatedProducts(product, 3);

  return (
    <main id="main-content" className="flex-1 bg-white">
      <ProductDetailClient
        key={product.id}
        product={product}
        relatedProducts={relatedProducts}
      />
    </main>
  );
}
