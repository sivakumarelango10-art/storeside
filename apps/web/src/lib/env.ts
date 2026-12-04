/**
 * Validated public frontend environment configuration.
 * Only `NEXT_PUBLIC_*` variables are read here; never access backend secrets.
 */

export interface PublicFrontendEnv {
  apiUrl: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
}

const DEFAULT_LOCAL_API_URL = "http://localhost:4000/api/v1";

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

function readOptionalApiUrl(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return DEFAULT_LOCAL_API_URL;
  }
  return normalizeHttpUrl(trimmed, "NEXT_PUBLIC_API_URL");
}

/**
 * Returns the normalized NestJS API base URL (without trailing slash).
 */
export function getApiBaseUrl(): string {
  return readOptionalApiUrl(process.env.NEXT_PUBLIC_API_URL);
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
 * Throws a descriptive error (without exposing secret values) when misconfigured.
 */
export function getPublicEnv(): PublicFrontendEnv {
  const apiUrl = getApiBaseUrl();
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
