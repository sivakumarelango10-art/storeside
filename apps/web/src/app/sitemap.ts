import type { MetadataRoute } from "next";
import { CATALOG_PRODUCTS } from "@/data/catalog";
import { DEMO_STORES } from "@/data/stores";
import { getSiteUrl } from "@/lib/seo";

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getSiteUrl();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${siteUrl}/products`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/stores`, changeFrequency: "weekly", priority: 0.85 },
  ];

  const productRoutes: MetadataRoute.Sitemap = CATALOG_PRODUCTS.map(
    (product) => ({
      url: `${siteUrl}/products/${product.slug}`,
      changeFrequency: "weekly",
      priority: 0.8,
    }),
  );

  const storeRoutes: MetadataRoute.Sitemap = DEMO_STORES.map((store) => ({
    url: `${siteUrl}/store/${store.slug}`,
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  return [...staticRoutes, ...productRoutes, ...storeRoutes];
}
