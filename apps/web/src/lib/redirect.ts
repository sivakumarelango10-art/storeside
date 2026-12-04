const AUTH_ROUTES = new Set(["/login", "/register", "/reset-password"]);

/**
 * Validates a redirect destination to prevent open-redirect vulnerabilities
 * and login/register redirect loops.
 */
export function sanitizeRedirectPath(
  rawPath: string | null | undefined,
  fallback = "/account"
): string {
  if (!rawPath) {
    return fallback;
  }

  const trimmed = rawPath.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return fallback;
  }

  try {
    const base = "http://localhost";
    const parsed = new URL(trimmed, base);
    if (parsed.origin !== base) {
      return fallback;
    }

    if (AUTH_ROUTES.has(parsed.pathname)) {
      return fallback;
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
