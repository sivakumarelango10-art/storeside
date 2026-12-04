import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/products", "/products/", "/stores/"],
        disallow: [
          "/admin/",
          "/dashboard",
          "/dashboard/",
          "/account/",
          "/cart",
          "/checkout",
          "/wishlist",
          "/login",
          "/register",
          "/reset-password",
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
