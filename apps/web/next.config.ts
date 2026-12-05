import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      {
        protocol: "http",
        hostname: "127.0.0.1",
        port: "54321",
        pathname: "/storage/v1/object/public/**",
      },
      {
        protocol: "http",
        hostname: "localhost",
        port: "54321",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  async rewrites() {
    const rawOrigin = process.env.BACKEND_API_ORIGIN?.trim();
    if (!rawOrigin) {
      return [];
    }
    try {
      const parsed = new URL(rawOrigin);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return [];
      }
      const isProdOrVercel =
        process.env.NODE_ENV === "production" ||
        Boolean(process.env.VERCEL?.trim());
      const hostname = parsed.hostname.toLowerCase();
      if (
        isProdOrVercel &&
        (hostname === "localhost" ||
          hostname === "127.0.0.1" ||
          hostname === "::1" ||
          hostname === "[::1]")
      ) {
        return [];
      }
      return [
        {
          source: "/api/:path*",
          destination: `${parsed.origin}/api/:path*`,
        },
      ];
    } catch {
      return [];
    }
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
