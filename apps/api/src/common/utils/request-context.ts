import type { Request } from 'express';

export interface RequestAuditMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

/**
 * Extracts sanitized client IP and User-Agent metadata for immutable audit logs.
 */
export function extractRequestAuditMeta(req: Request): RequestAuditMeta {
  const forwarded = req.header('x-forwarded-for')?.split(',')[0]?.trim();
  const ipAddress = forwarded || req.ip || null;
  const userAgent = req.header('user-agent')?.trim() || null;
  return { ipAddress, userAgent };
}
