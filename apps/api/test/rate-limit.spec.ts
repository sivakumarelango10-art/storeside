import { Controller, ExecutionContext, Get, INestApplication, Post, Req } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.setup';
import { ERROR_CODES } from '../src/common/constants/error-codes';
import { RateLimitGuard, resolveRateLimitPolicy } from '../src/common/guards/rate-limit.guard';
import { validateEnv } from '../src/config/env.validation';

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

@Controller()
class RateLimitProbeController {
  @Get('health')
  health(@Req() req: Request) {
    return { status: 'ok', ip: req.ip };
  }

  @Post('checkout')
  checkout(@Req() req: Request) {
    return { status: 'ok', ip: req.ip };
  }

  @Post('auth/sync')
  authSync(@Req() req: Request) {
    return { status: 'ok', ip: req.ip };
  }
}

async function createRateLimitTestApp(envOverrides: Record<string, unknown>): Promise<{
  app: INestApplication;
  expressTrustProxy: unknown;
}> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [() => validateEnv(envOverrides)],
      }),
    ],
    controllers: [RateLimitProbeController],
    providers: [{ provide: APP_GUARD, useClass: RateLimitGuard }],
  }).compile();

  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();

  const expressApp = app.getHttpAdapter().getInstance() as {
    get: (setting: string) => unknown;
  };
  return { app, expressTrustProxy: expressApp.get('trust proxy') };
}

describe('Express trust proxy + RateLimitGuard HTTP integration', () => {
  afterEach(() => {
    delete process.env['RATE_LIMIT_ENABLED'];
  });

  it('ignores spoofed forwarding headers on direct requests when TRUST_PROXY_HOPS=0', async () => {
    process.env['RATE_LIMIT_ENABLED'] = 'true';
    const { app, expressTrustProxy } = await createRateLimitTestApp({
      NODE_ENV: 'test',
      TRUST_PROXY_HOPS: '0',
    });
    expect(expressTrustProxy).toBe(false);

    try {
      const server = app.getHttpServer();

      // Rotate spoofed forwarding headers on every call; socket IP stays unchanged so all 20 hit one bucket
      for (let i = 0; i < 20; i += 1) {
        const res = await request(server)
          .post('/api/v1/checkout')
          .set('X-Forwarded-For', `198.51.100.${i + 1}`)
          .set('X-Real-IP', `203.0.113.${i + 1}`)
          .set('Forwarded', `for=192.0.2.${i + 1}`)
          .expect(201);
        expect(res.headers['x-ratelimit-limit']).toBe('20');
        expect(res.headers['x-ratelimit-remaining']).toBe(String(19 - i));
      }

      const overflow = await request(server)
        .post('/api/v1/checkout')
        .set('X-Forwarded-For', '203.0.113.250')
        .set('X-Real-IP', '203.0.113.251')
        .expect(429);
      expect(overflow.body.error.code).toBe(ERROR_CODES.TOO_MANY_REQUESTS);

      // Health endpoint stays exempt even while checkout bucket is throttled
      await request(server)
        .get('/api/v1/health')
        .set('X-Forwarded-For', '203.0.113.250')
        .expect(200);
    } finally {
      await app.close();
    }
  }, 15_000);

  it('isolates genuine clients behind 1 trusted Cloud Run proxy hop and blocks leftmost XFF spoofing', async () => {
    process.env['RATE_LIMIT_ENABLED'] = 'true';
    const { app, expressTrustProxy } = await createRateLimitTestApp({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://postgres:pass@db.example.com:5432/postgres',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      SUPABASE_SECRET_KEY: 'sb_secret_test',
      SUPABASE_JWKS_URL: 'https://example.supabase.co/auth/v1/.well-known/jwks.json',
      GOOGLE_CLOUD_PROJECT_ID: 'storeside-prod',
      GOOGLE_CLOUD_LOCATION: 'us-central1',
      GOOGLE_CLOUD_TASKS_QUEUE: 'storeside-refund-queue',
      WORKER_BASE_URL: 'https://storeside-worker-abc-uc.a.run.app',
      WORKER_OIDC_AUDIENCE: 'https://storeside-worker-abc-uc.a.run.app',
      GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT: 'storeside-tasks@storeside-prod.iam.gserviceaccount.com',
    });
    expect(expressTrustProxy).toBe(1);

    try {
      const server = app.getHttpServer();

      // Client A rotates attacker-supplied leftmost XFF entries while Cloud Run appends true rightmost IP
      for (let i = 0; i < 20; i += 1) {
        const res = await request(server)
          .post('/api/v1/checkout')
          .set('X-Forwarded-For', `1.1.1.${i + 1}, 8.8.8.${i + 1}, 203.0.113.10`)
          .expect(201);
        expect(res.body.ip).toBe('203.0.113.10');
        expect(res.headers['x-ratelimit-remaining']).toBe(String(19 - i));
      }

      // Spoofing another leftmost XFF still maps to 203.0.113.10 and hits 429
      await request(server)
        .post('/api/v1/checkout')
        .set('X-Forwarded-For', '9.9.9.9, 203.0.113.10')
        .expect(429);

      // Genuine Client B retains its own independent rate-limit bucket
      const clientB = await request(server)
        .post('/api/v1/checkout')
        .set('X-Forwarded-For', '203.0.113.20')
        .expect(201);
      expect(clientB.body.ip).toBe('203.0.113.20');
      expect(clientB.headers['x-ratelimit-limit']).toBe('20');
      expect(clientB.headers['x-ratelimit-remaining']).toBe('19');

      // Dual-stack IPv4-mapped IPv6 representation shares the same bucket as plain IPv4
      const clientCFirst = await request(server)
        .post('/api/v1/checkout')
        .set('X-Forwarded-For', '::ffff:203.0.113.77')
        .expect(201);
      expect(clientCFirst.headers['x-ratelimit-remaining']).toBe('19');

      const clientCSecond = await request(server)
        .post('/api/v1/checkout')
        .set('X-Forwarded-For', '203.0.113.77')
        .expect(201);
      expect(clientCSecond.headers['x-ratelimit-remaining']).toBe('18');
    } finally {
      await app.close();
    }
  }, 15_000);

  it('resolves the genuine client IP behind a 2-hop Vercel Edge + Cloud Run proxy chain', async () => {
    process.env['RATE_LIMIT_ENABLED'] = 'true';
    const { app, expressTrustProxy } = await createRateLimitTestApp({
      NODE_ENV: 'test',
      TRUST_PROXY_HOPS: '2',
    });
    expect(expressTrustProxy).toBe(2);

    try {
      const server = app.getHttpServer();

      for (let i = 0; i < 20; i += 1) {
        // Format: [spoofed_client_xff], <real_client_added_by_vercel>, <vercel_edge_added_by_cloud_run>
        const res = await request(server)
          .post('/api/v1/checkout')
          .set('X-Forwarded-For', `1.2.3.${i + 1}, 203.0.113.80, 198.51.100.${(i % 4) + 1}`)
          .expect(201);
        expect(res.body.ip).toBe('203.0.113.80');
        expect(res.headers['x-ratelimit-remaining']).toBe(String(19 - i));
      }

      await request(server)
        .post('/api/v1/checkout')
        .set('X-Forwarded-For', '9.9.9.9, 203.0.113.80, 198.51.100.99')
        .expect(429);

      // Auth write policy threshold (30/min) remains intact for a separate bucket on the same IP
      const authRes = await request(server)
        .post('/api/v1/auth/sync')
        .set('X-Forwarded-For', '203.0.113.80, 198.51.100.99')
        .expect(201);
      expect(authRes.headers['x-ratelimit-limit']).toBe('30');
      expect(authRes.headers['x-ratelimit-remaining']).toBe('29');
    } finally {
      await app.close();
    }
  }, 15_000);
});
