import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getAllStores,
  getStoreBySlug,
  getStoreProducts,
} from "@/data/stores";
import { StorefrontClient } from "@/components/stores/storefront-client";

interface StorePageProps {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return getAllStores().map((store) => ({
    slug: store.slug,
  }));
}

export async function generateMetadata({
  params,
}: StorePageProps): Promise<Metadata> {
  const { slug } = await params;
  const store = getStoreBySlug(slug);

  if (!store) {
    return {
      title: "Store Not Found",
      description: "The requested independent store could not be found.",
    };
  }

  return {
    title: `${store.name} — Independent Storefront`,
    description: `${store.description} Located in ${store.location}.`,
  };
}

/** Public independent seller storefront route (/store/[slug]). */
export default async function StorefrontPage({ params }: StorePageProps) {
  const { slug } = await params;
  const store = getStoreBySlug(slug);

  if (!store) {
    notFound();
  }

  const products = getStoreProducts(store);

  return (
    <main id="main-content" className="flex-1 bg-white">
      <StorefrontClient store={store} products={products} />
    </main>
  );
}
