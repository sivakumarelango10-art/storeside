import { ExecutionContext } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../src/common/constants/error-codes';
import { RateLimitGuard, resolveRateLimitPolicy } from '../src/common/guards/rate-limit.guard';

function createMockContext(
  path: string,
  method = 'GET',
  ip = '192.0.2.1',
): {
  ctx: ExecutionContext;
  headers: Record<string, string>;
} {
  const headers: Record<string, string> = {};
  const req = {
    originalUrl: path,
    url: path,
    method,
    ip,
    socket: { remoteAddress: ip },
  };
  const res = {
    setHeader: (name: string, value: string) => {
      headers[name] = value;
    },
  };
  const ctx = {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as unknown as ExecutionContext;
  return { ctx, headers };
}

describe('RateLimitGuard', () => {
  afterEach(() => {
    delete process.env['RATE_LIMIT_ENABLED'];
  });

  it('skips health endpoints and assigns stricter policies to checkout/auth/admin', () => {
    expect(resolveRateLimitPolicy('/api/v1/health', 'GET')).toBeNull();
    expect(resolveRateLimitPolicy('/api/v1/health/ready', 'GET')).toBeNull();
    expect(resolveRateLimitPolicy('/api/v1/checkout', 'POST')?.limit).toBe(20);
    expect(
      resolveRateLimitPolicy('/api/v1/storefront/green-leaf/checkout/sessions', 'POST')?.bucket,
    ).toBe('checkout');
    expect(resolveRateLimitPolicy('/api/v1/auth/sync', 'POST')?.limit).toBe(30);
    expect(resolveRateLimitPolicy('/api/v1/admin/stores', 'GET')?.limit).toBe(60);
    expect(resolveRateLimitPolicy('/api/v1/storefront/products', 'GET')?.limit).toBe(180);
  });

  it('allows up to policy limit and returns 429 TOO_MANY_REQUESTS on overflow', () => {
    process.env['RATE_LIMIT_ENABLED'] = 'true';
    const guard = new RateLimitGuard();

    for (let i = 0; i < 20; i += 1) {
      const { ctx, headers } = createMockContext('/api/v1/checkout', 'POST', '10.0.0.5');
      expect(guard.canActivate(ctx)).toBe(true);
      expect(headers['X-RateLimit-Limit']).toBe('20');
      expect(headers['X-RateLimit-Remaining']).toBe(String(19 - i));
    }

    const overflow = createMockContext('/api/v1/checkout', 'POST', '10.0.0.5');
    try {
      guard.canActivate(overflow.ctx);
      expect.unreachable('Expected rate limit exception');
    } catch (err: unknown) {
      const httpErr = err as { getStatus: () => number; getResponse: () => { code: string } };
      expect(httpErr.getStatus()).toBe(429);
      expect(httpErr.getResponse().code).toBe(ERROR_CODES.TOO_MANY_REQUESTS);
      expect(Number(overflow.headers['Retry-After'])).toBeGreaterThanOrEqual(1);
    }

    // Independent client IP retains full quota
    const otherIp = createMockContext('/api/v1/checkout', 'POST', '10.0.0.99');
    expect(guard.canActivate(otherIp.ctx)).toBe(true);
    expect(otherIp.headers['X-RateLimit-Remaining']).toBe('19');
  });
});
