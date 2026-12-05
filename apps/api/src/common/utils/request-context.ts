import type { Request } from 'express';

export interface RequestAuditMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

/**
 * Resolves and normalizes the client IP using Express's `trust proxy`-validated `req.ip`
 * (falling back to socket remote address only if `req.ip` is absent). Never reads raw
 * `X-Forwarded-For`, `X-Real-IP`, or `Forwarded` headers directly.
 */
export function resolveClientIp(req: Request): string | null {
  const rawIp = req.ip || req.socket?.remoteAddress;
  const trimmed = rawIp?.trim();
  if (!trimmed) {
    return null;
  }

  const unbracketed =
    trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed;
  const normalized = unbracketed.toLowerCase();
  return normalized.startsWith('::ffff:') ? normalized.slice('::ffff:'.length) : normalized;
}

/**
 * Extracts sanitized client IP and User-Agent metadata for immutable audit logs.
 */
export function extractRequestAuditMeta(req: Request): RequestAuditMeta {
  const ipAddress = resolveClientIp(req);
  const userAgent = req.header('user-agent')?.trim() || null;
  return { ipAddress, userAgent };
}
