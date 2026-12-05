const FALLBACK_SITE_URL = "http://localhost:3000";

function normalizeOrigin(raw: string): string | null {
  try {
    const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    return new URL(candidate).origin;
  } catch {
    return null;
  }
}

export function getSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    return normalizeOrigin(configured) ?? FALLBACK_SITE_URL;
  }

  const vercelHost =
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ||
    process.env.VERCEL_URL?.trim();
  if (vercelHost) {
    return normalizeOrigin(vercelHost) ?? FALLBACK_SITE_URL;
  }

  return FALLBACK_SITE_URL;
}

export function getSiteMetadataBase(): URL {
  return new URL(getSiteUrl());
}
