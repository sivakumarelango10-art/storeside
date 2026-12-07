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

const CUSTOMER_CONFIG_UNAVAILABLE_MESSAGE =
  "Storefront services are temporarily unavailable while configuration is being completed. Please check back shortly.";

/**
 * Thrown when required public API routing environment configuration is missing or invalid.
 * Keeps detailed remediation guidance on `adminMessage`/`message` while providing a safe
 * non-technical fallback for customer UI components.
 */
export class ApiConfigurationError extends Error {
  readonly code = "API_CONFIGURATION_ERROR" as const;
  readonly isConfigurationError = true as const;
  readonly adminMessage: string;
  readonly customerMessage: string;

  constructor(
    adminMessage: string,
    customerMessage = CUSTOMER_CONFIG_UNAVAILABLE_MESSAGE
  ) {
    super(adminMessage);
    this.name = "ApiConfigurationError";
    this.adminMessage = adminMessage;
    this.customerMessage = customerMessage;
  }
}

export function isApiConfigurationError(
  error: unknown
): error is ApiConfigurationError {
  return (
    error instanceof ApiConfigurationError ||
    (typeof error === "object" &&
      error !== null &&
      "isConfigurationError" in error &&
      (error as { isConfigurationError?: unknown }).isConfigurationError === true)
  );
}

const DEFAULT_LOCAL_API_URL = "http://localhost:4000/api/v1";
const SAME_ORIGIN_API_PREFIX = "/api/v1";
const LOCALHOST_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function normalizeHttpUrl(raw: string | undefined, name: string): string {
  const trimmed = raw?.trim();
  if (!trimmed) {
    throw new ApiConfigurationError(
      `Missing required public environment variable: ${name}`
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ApiConfigurationError(`Invalid URL in environment variable ${name}`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ApiConfigurationError(
      `Environment variable ${name} must use http or https`
    );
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

function readValidBackendRewriteOrigin(): string | undefined {
  const backendOriginRaw = process.env.BACKEND_API_ORIGIN?.trim();
  if (!backendOriginRaw) {
    return undefined;
  }

  try {
    const normalizedBackendOrigin = normalizeHttpUrl(
      backendOriginRaw,
      "BACKEND_API_ORIGIN"
    );
    const backendOrigin = new URL(normalizedBackendOrigin).origin;
    const productionOrVercel = isProductionRuntime() || isVercelRuntime();
    if (productionOrVercel && isLocalhostUrl(backendOrigin)) {
      return undefined;
    }
    return backendOrigin;
  } catch {
    return undefined;
  }
}

export function isSameOriginRewriteConfigured(): boolean {
  if (
    process.env.NEXT_PUBLIC_API_REWRITE_CONFIGURED?.trim().toLowerCase() ===
    "true"
  ) {
    return true;
  }
  return Boolean(readValidBackendRewriteOrigin());
}

function readBrowserApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim();
  const disallowLocalhost =
    isProductionRuntime() || isVercelRuntime() || !isLocalBrowserHost();

  if (raw) {
    const normalized = normalizePublicApiBase(raw, "NEXT_PUBLIC_API_URL");
    if (normalized.startsWith("/")) {
      if (disallowLocalhost && !isSameOriginRewriteConfigured()) {
        throw new ApiConfigurationError(
          `Same-origin NEXT_PUBLIC_API_URL="${normalized}" requires BACKEND_API_ORIGIN to be configured for Next.js API rewrites. Configure NEXT_PUBLIC_API_URL with your deployed API URL ending in /api/v1 or set BACKEND_API_ORIGIN.`
        );
      }
      return normalized;
    }
    if (disallowLocalhost && isLocalhostUrl(normalized)) {
      throw new ApiConfigurationError(
        "NEXT_PUBLIC_API_URL must use a deployed API URL in production or Vercel; localhost is only valid for local development."
      );
    }
    return normalized;
  }

  if (disallowLocalhost) {
    if (isSameOriginRewriteConfigured()) {
      return SAME_ORIGIN_API_PREFIX;
    }
    throw new ApiConfigurationError(
      "Missing required public environment variable: NEXT_PUBLIC_API_URL. Configure it with the deployed API URL ending in /api/v1, or set BACKEND_API_ORIGIN for same-origin /api/v1 rewrites."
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
        throw new ApiConfigurationError(
          "NEXT_PUBLIC_API_URL must use a deployed API URL in production or Vercel; localhost is only valid for local development."
        );
      }
      return normalized;
    } else {
      relativePrefix = normalized;
    }
  }

  const backendOrigin = readValidBackendRewriteOrigin();
  if (backendOrigin) {
    return relativePrefix === "/"
      ? backendOrigin
      : `${backendOrigin}${relativePrefix}`;
  }

  if (isSameOriginRewriteConfigured()) {
    const serverOrigin = resolveServerOrigin();
    if (serverOrigin) {
      return relativePrefix === "/"
        ? serverOrigin
        : `${serverOrigin}${relativePrefix}`;
    }
  }

  if (!productionOrVercel) {
    return DEFAULT_LOCAL_API_URL;
  }

  throw new ApiConfigurationError(
    "Cannot resolve an absolute server-side API URL in production or Vercel without NEXT_PUBLIC_API_URL or BACKEND_API_ORIGIN."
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
 * Validates and returns public Supabase and API settings for runtime consumers.
 * Keeps Supabase client initialization independent of API routing availability.
 */
export function getPublicEnv(): PublicFrontendEnv {
  const rawApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
  let apiUrl =
    isProductionRuntime() || isVercelRuntime()
      ? SAME_ORIGIN_API_PREFIX
      : DEFAULT_LOCAL_API_URL;
  if (rawApiUrl) {
    apiUrl = normalizePublicApiBase(rawApiUrl, "NEXT_PUBLIC_API_URL");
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
