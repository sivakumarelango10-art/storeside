import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ERROR_CODES } from '../constants/error-codes';
import { resolveClientIp } from '../utils/request-context';

interface RateBucket {
  count: number;
  resetAt: number;
}

export interface RateLimitPolicy {
  bucket: string;
  limit: number;
  windowMs: number;
}

const DEFAULT_WINDOW_MS = 60_000;
const MAX_STORED_BUCKETS = 10_000;

export function resolveRateLimitPolicy(path: string, method: string): RateLimitPolicy | null {
  if (path.startsWith('/api/v1/health')) {
    return null;
  }
  if (path.startsWith('/api/v1/auth/sync') || (path === '/api/v1/auth/me' && method !== 'GET')) {
    return { bucket: 'auth_write', limit: 30, windowMs: DEFAULT_WINDOW_MS };
  }
  if (
    path.startsWith('/api/v1/checkout') ||
    /^\/api\/v1\/storefront\/[^/]+\/checkout(?:\/|$)/.test(path)
  ) {
    return { bucket: 'checkout', limit: 20, windowMs: DEFAULT_WINDOW_MS };
  }
  if (path.startsWith('/api/v1/webhooks')) {
    return { bucket: 'webhooks', limit: 300, windowMs: DEFAULT_WINDOW_MS };
  }
  if (path.startsWith('/api/v1/admin')) {
    return { bucket: 'admin', limit: 60, windowMs: DEFAULT_WINDOW_MS };
  }
  return { bucket: 'api_default', limit: 180, windowMs: DEFAULT_WINDOW_MS };
}

/**
 * In-memory per-IP sliding/fixed-window rate limiter protecting auth, checkout,
 * admin, and public storefront endpoints from abusive burst traffic.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, RateBucket>();

  canActivate(context: ExecutionContext): boolean {
    const isTestEnv =
      (process.env['NODE_ENV'] === 'test' || Boolean(process.env['VITEST'])) &&
      process.env['RATE_LIMIT_ENABLED'] !== 'true';
    if (isTestEnv) {
      return true;
    }

    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const path = req.originalUrl?.split('?')[0] ?? req.url ?? '/';
    const policy = resolveRateLimitPolicy(path, req.method.toUpperCase());
    if (!policy) {
      return true;
    }

    const clientIp = resolveClientIp(req) ?? 'unknown';
    const key = `${policy.bucket}:${clientIp}`;
    const now = Date.now();

    let bucket = this.buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      this.pruneExpiredIfNeeded(now);
      bucket = { count: 0, resetAt: now + policy.windowMs };
      this.buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, policy.limit - bucket.count);

    res.setHeader('X-RateLimit-Limit', String(policy.limit));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (bucket.count > policy.limit) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      throw new HttpException(
        {
          code: ERROR_CODES.TOO_MANY_REQUESTS,
          message: 'Too many requests; please retry shortly',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }

  private pruneExpiredIfNeeded(now: number): void {
    if (this.buckets.size < MAX_STORED_BUCKETS) {
      return;
    }
    for (const [k, v] of this.buckets.entries()) {
      if (now >= v.resetAt) {
        this.buckets.delete(k);
      }
    }
    if (this.buckets.size >= MAX_STORED_BUCKETS) {
      const firstKey = this.buckets.keys().next().value;
      if (firstKey !== undefined) {
        this.buckets.delete(firstKey);
      }
    }
  }
}
