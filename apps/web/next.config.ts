import type { NextConfig } from "next";

const LOCALHOST_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
]);

function resolveBackendRewriteOrigin(): string | undefined {
  const rawOrigin = process.env.BACKEND_API_ORIGIN?.trim();
  if (!rawOrigin) {
    return undefined;
  }

  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      console.warn(
        "[StoreSide Config] Ignoring BACKEND_API_ORIGIN because it must use http:// or https://."
      );
      return undefined;
    }

    const isProdOrVercel =
      process.env.NODE_ENV === "production" ||
      Boolean(process.env.VERCEL?.trim());
    const hostname = parsed.hostname.toLowerCase();

    if (isProdOrVercel && LOCALHOST_HOSTNAMES.has(hostname)) {
      console.warn(
        "[StoreSide Config] Ignoring localhost BACKEND_API_ORIGIN in production/Vercel deployment."
      );
      return undefined;
    }

    return parsed.origin;
  } catch {
    console.warn(
      "[StoreSide Config] Ignoring invalid URL in BACKEND_API_ORIGIN."
    );
    return undefined;
  }
}

const backendRewriteOrigin = resolveBackendRewriteOrigin();

function warnOnBuildConfigurationIssues(): void {
  const isVercelBuild = Boolean(process.env.VERCEL?.trim());
  if (!isVercelBuild && process.env.NODE_ENV !== "production") {
    return;
  }

  const rawApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!rawApiUrl && !backendRewriteOrigin) {
    console.warn(
      "[StoreSide Config] NEXT_PUBLIC_API_URL is not set and BACKEND_API_ORIGIN is unset. Set NEXT_PUBLIC_API_URL=https://<api-host>/api/v1 before deploying to Vercel."
    );
    return;
  }

  if (rawApiUrl?.startsWith("/") && !backendRewriteOrigin) {
    console.warn(
      `[StoreSide Config] NEXT_PUBLIC_API_URL="${rawApiUrl}" uses same-origin routing without BACKEND_API_ORIGIN. Browser API requests will fail unless BACKEND_API_ORIGIN is set.`
    );
    return;
  }

  if (rawApiUrl && !rawApiUrl.startsWith("/")) {
    try {
      const parsed = new URL(rawApiUrl);
      if (LOCALHOST_HOSTNAMES.has(parsed.hostname.toLowerCase())) {
        console.warn(
          "[StoreSide Config] NEXT_PUBLIC_API_URL points to localhost in a production/Vercel build."
        );
      }
    } catch {
      console.warn(
        "[StoreSide Config] NEXT_PUBLIC_API_URL is not a valid http(s) URL."
      );
    }
  }
}

warnOnBuildConfigurationIssues();

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  ...(backendRewriteOrigin
    ? {
        env: {
          NEXT_PUBLIC_API_REWRITE_CONFIGURED: "true",
        },
      }
    : {}),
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
    if (!backendRewriteOrigin) {
      return [];
    }
    return [
      {
        source: "/api/:path*",
        destination: `${backendRewriteOrigin}/api/:path*`,
      },
    ];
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
