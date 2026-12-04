const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|authorization|apikey|api_key|credential|cookie)/i;

/**
 * Recursively redacts sensitive keys before exposing audit JSON metadata over admin APIs.
 */
export function sanitizeAdminJsonValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value ?? null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAdminJsonValue(item));
  }
  if (typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        clean[key] = '[REDACTED]';
      } else {
        clean[key] = sanitizeAdminJsonValue(entry);
      }
    }
    return clean;
  }
  return value;
}

export function sanitizeAuditPayload(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return sanitizeAdminJsonValue(value) as Record<string, unknown>;
}

export function decimalToNumber(value: unknown): number {
  if (value === null || value === undefined) {
    return 0;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}
