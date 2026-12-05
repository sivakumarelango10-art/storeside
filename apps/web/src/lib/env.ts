/**
 * Validated public frontend environment configuration and API URL resolution.
 * Only `NEXT_PUBLIC_*` and public Vercel runtime host variables are read here;
 * never access backend secrets or database credentials.
 */

export interface PublicFrontendEnv {
  apiUrl: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
}

const DEFAULT_LOCAL_API_URL = "http://localhost:4000/api/v1";
const SAME_ORIGIN_API_PREFIX = "/api/v1";
const LOCALHOST_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function normalizeHttpUrl(raw: string | undefined, name: string): string {
  const trimmed = raw?.trim();
  if (!trimmed) {
    throw new Error(`Missing required public environment variable: ${name}`);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid URL in environment variable ${name}`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Environment variable ${name} must use http or https`);
  }

  return trimmed.replace(/\/+$/, "");
}

function normalizePublicApiBase(raw: string, name: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("/")) {
    const normalized = trimmed.replace(/\/+$/, "");
    return normalized || "/";
  }
  return normalizeHttpUrl(trimmed, name);
}

function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return LOCALHOST_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function normalizeOrigin(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return undefined;
  }
  try {
    const candidate = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    return new URL(candidate).origin;
  } catch {
    return undefined;
  }
}

function isVercelRuntime(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_VERCEL_ENV?.trim() ||
      process.env.VERCEL?.trim() ||
      process.env.VERCEL_URL?.trim() ||
      process.env.NEXT_PUBLIC_VERCEL_URL?.trim()
  );
}

function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.NEXT_PUBLIC_VERCEL_ENV?.trim() === "production" ||
    process.env.VERCEL_ENV?.trim() === "production"
  );
}

function isLocalBrowserHost(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return LOCALHOST_HOSTNAMES.has(window.location.hostname.toLowerCase());
}

function resolveServerOrigin(): string | undefined {
  // Prefer per-deployment VERCEL_URL so Preview deployments hit their own API deployment.
  const vercelHosts = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.NEXT_PUBLIC_VERCEL_URL,
  ];
  for (const host of vercelHosts) {
    const origin = normalizeOrigin(host);
    if (origin) {
      return origin;
    }
  }

  const siteOrigin = normalizeOrigin(process.env.NEXT_PUBLIC_SITE_URL);
  if (siteOrigin && (!isProductionRuntime() || !isLocalhostUrl(siteOrigin))) {
    return siteOrigin;
  }

  return undefined;
}

function readBrowserApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim();
  const disallowLocalhost =
    isProductionRuntime() || isVercelRuntime() || !isLocalBrowserHost();

  if (raw) {
    const normalized = normalizePublicApiBase(raw, "NEXT_PUBLIC_API_URL");
    if (normalized.startsWith("/")) {
      return normalized;
    }
    if (disallowLocalhost && isLocalhostUrl(normalized)) {
      throw new Error(
        "NEXT_PUBLIC_API_URL must use a deployed API URL in production or Vercel; localhost is only valid for local development."
      );
    }
    return normalized;
  }

  if (disallowLocalhost) {
    throw new Error(
      "Missing required public environment variable: NEXT_PUBLIC_API_URL. Configure it with the deployed StoreSide API base URL ending in /api/v1, or explicitly set /api/v1 when a same-origin API rewrite is configured."
    );
  }

  return DEFAULT_LOCAL_API_URL;
}

function readServerApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim();
  const productionOrVercel = isProductionRuntime() || isVercelRuntime();

  let relativePrefix = SAME_ORIGIN_API_PREFIX;
  if (raw) {
    const normalized = normalizePublicApiBase(raw, "NEXT_PUBLIC_API_URL");
    if (!normalized.startsWith("/")) {
      if (productionOrVercel && isLocalhostUrl(normalized)) {
        throw new Error(
          "NEXT_PUBLIC_API_URL must use a deployed API URL in production or Vercel; localhost is only valid for local development."
        );
      }
      return normalized;
    } else {
      relativePrefix = normalized;
    }
  }

  const backendOriginRaw = process.env.BACKEND_API_ORIGIN?.trim();
  if (backendOriginRaw) {
    const normalizedBackendOrigin = normalizeHttpUrl(backendOriginRaw, "BACKEND_API_ORIGIN");
    const backendOrigin = new URL(normalizedBackendOrigin).origin;
    if (!productionOrVercel || !isLocalhostUrl(backendOrigin)) {
      return relativePrefix === "/" ? backendOrigin : `${backendOrigin}${relativePrefix}`;
    }
  }

  const serverOrigin = resolveServerOrigin();
  if (serverOrigin) {
    return relativePrefix === "/"
      ? serverOrigin
      : `${serverOrigin}${relativePrefix}`;
  }

  if (!productionOrVercel) {
    return DEFAULT_LOCAL_API_URL;
  }

  throw new Error(
    "Cannot resolve an absolute server-side API URL in production or Vercel without VERCEL_URL, NEXT_PUBLIC_SITE_URL, or a non-localhost NEXT_PUBLIC_API_URL"
  );
}

/**
 * Returns the normalized NestJS API base URL (relative `/api/v1` in deployed browsers;
 * absolute URL with `https://` origin in server-side Node.js fetches).
 */
export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    return readBrowserApiBaseUrl();
  }
  return readServerApiBaseUrl();
}

/**
 * Builds the complete request URL for `apiClient` across both browser (relative `/api/v1/...`)
 * and server-side Node.js contexts (absolute URL).
 */
export function resolveApiRequestUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>
): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const baseUrl = getApiBaseUrl();

  const searchParams = new URLSearchParams();
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== "") {
        searchParams.set(key, String(value));
      }
    }
  }
  const queryString = searchParams.toString();

  if (baseUrl.startsWith("/")) {
    const joined = baseUrl === "/" ? normalizedPath : `${baseUrl}${normalizedPath}`;
    return queryString ? `${joined}?${queryString}` : joined;
  }

  const url = new URL(`${baseUrl}${normalizedPath}`);
  if (queryString) {
    url.search = queryString;
  }
  return url.toString();
}

/**
 * Checks whether required Supabase public environment variables are configured and valid.
 */
export function isSupabaseEnvConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key) {
    return false;
  }
  try {
    normalizeHttpUrl(url, "NEXT_PUBLIC_SUPABASE_URL");
    return key.length > 0;
  } catch {
    return false;
  }
}

/**
 * Validates and returns all required public frontend environment values.
 * Safe during builds and middleware where an internal server origin is unnecessary.
 */
export function getPublicEnv(): PublicFrontendEnv {
  let apiUrl = SAME_ORIGIN_API_PREFIX;
  if (typeof window !== "undefined") {
    apiUrl = readBrowserApiBaseUrl();
  } else {
    const raw = process.env.NEXT_PUBLIC_API_URL?.trim();
    if (raw) {
      const normalized = normalizePublicApiBase(raw, "NEXT_PUBLIC_API_URL");
      if (
        !normalized.startsWith("/") &&
        (isProductionRuntime() || isVercelRuntime()) &&
        isLocalhostUrl(normalized)
      ) {
        throw new Error(
          "NEXT_PUBLIC_API_URL must use a deployed API URL in production or Vercel; localhost is only valid for local development."
        );
      }
      apiUrl = normalized;
    } else if (isProductionRuntime() || isVercelRuntime()) {
      throw new Error(
        "Missing required public environment variable: NEXT_PUBLIC_API_URL. Configure the deployed StoreSide API base URL ending in /api/v1."
      );
    } else {
      apiUrl = DEFAULT_LOCAL_API_URL;
    }
  }

  const supabaseUrl = normalizeHttpUrl(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    "NEXT_PUBLIC_SUPABASE_URL"
  );
  const supabasePublishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";

  if (!supabasePublishableKey) {
    throw new Error(
      "Missing required public environment variable: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"
    );
  }

  return {
    apiUrl,
    supabaseUrl,
    supabasePublishableKey,
  };
}
