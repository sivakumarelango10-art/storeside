import { Body, Controller, Get, INestApplication, Post, Req } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { IsNumber, IsString, Min } from 'class-validator';
import type { Request } from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { RateLimitGuard } from '../src/common/guards/rate-limit.guard';
import { extractRequestAuditMeta } from '../src/common/utils/request-context';
import { validateEnv, ValidatedEnv } from '../src/config/env.validation';
import { PrismaService } from '../src/database/prisma.service';
import { HealthController } from '../src/modules/health/health.controller';
import {
  DATABASE_READINESS_CHECKER,
  DatabaseReadinessChecker,
  HealthService,
} from '../src/modules/health/health.service';

class SamplePayloadDto {
  @IsString()
  name!: string;

  @IsNumber()
  @Min(0)
  price!: number;
}

@Controller('test-validation')
class TestValidationController {
  @Post()
  echo(@Body() body: SamplePayloadDto) {
    return { data: body };
  }
}

@Controller('probe')
class CorsAndAuditProbeController {
  @Get('read')
  read(@Req() req: Request) {
    return { data: extractRequestAuditMeta(req) };
  }

  @Post('write')
  write(@Req() req: Request) {
    return { data: extractRequestAuditMeta(req) };
  }
}

describe('Module 0 HTTP Integration', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const testEnv = validateEnv({ NODE_ENV: 'test' });
    const unconfiguredConfig = {
      get: <K extends keyof ValidatedEnv>(key: K) => testEnv[key],
    } as ConfigService<ValidatedEnv, true>;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(new PrismaService(unconfiguredConfig))
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health returns liveness payload and correlation header', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);

    expect(res.headers['x-request-id']).toMatch(/^req_/);
    expect(res.body).toEqual({
      data: {
        status: 'ok',
        service: 'storeside-api',
        timestamp: expect.any(String),
      },
    });
  });

  it('echoes valid incoming x-request-id and replaces unsafe values', async () => {
    const validRes = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('x-request-id', 'trace-abc-123')
      .expect(200);
    expect(validRes.headers['x-request-id']).toBe('trace-abc-123');

    const unsafeRes = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('x-request-id', 'bad id with spaces / <script>')
      .expect(200);
    expect(unsafeRes.headers['x-request-id']).toMatch(/^req_/);
  });

  it('GET /api/v1/health/ready reports not_configured when no DB checker is bound', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);

    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.checks.database).toBe('not_configured');
  });

  it('GET /api/docs-json serves OpenAPI document with expected public and internal route prefixes', async () => {
    const res = await request(app.getHttpServer()).get('/api/docs-json').expect(200);

    expect(res.body.openapi).toBeDefined();
    expect(res.body.info.title).toBe('StoreSide API');
    expect(res.body.paths['/api/v1/health']).toBeDefined();
    expect(res.body.paths['/api/v1/health/ready']).toBeDefined();
    expect(res.body.paths['/api/v1/auth/me']).toBeDefined();
    expect(res.body.paths['/api/v1/storefront/products']).toBeDefined();
    expect(res.body.paths['/api/v1/internal/cron/maintenance']).toBeUndefined();
    expect(
      Object.keys(res.body.paths as Record<string, unknown>).some((path) =>
        path.startsWith('/api/v1/internal/worker'),
      ),
    ).toBe(false);
  });

  it('returns consistent 404 envelope for unknown routes', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/does-not-exist').expect(404);

    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: expect.any(String),
        requestId: expect.any(String),
      },
    });
  });
});

describe('Readiness Checker & Global ValidationPipe', () => {
  it('returns 200 when DB readiness checker succeeds and 503 when it fails', async () => {
    let healthy = true;
    const checker: DatabaseReadinessChecker = {
      ping: async () => healthy,
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
      ],
      controllers: [HealthController],
      providers: [
        HealthService,
        {
          provide: DATABASE_READINESS_CHECKER,
          useValue: checker,
        },
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    try {
      const upRes = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);
      expect(upRes.body.data.checks.database).toBe('up');

      healthy = false;
      const downRes = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
      expect(downRes.body.error.code).toBe('SERVICE_UNAVAILABLE');
    } finally {
      await app.close();
    }
  });

  it('rejects unknown properties and invalid fields with structured VALIDATION_ERROR', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
      ],
      controllers: [TestValidationController],
    }).compile();

    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    try {
      const res = await request(app.getHttpServer())
        .post('/api/v1/test-validation')
        .send({ name: 'Shirt', price: -10, extraField: 'blocked' })
        .expect(400);

      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'extraField' }),
          expect.objectContaining({ field: 'price' }),
        ]),
      );
    } finally {
      await app.close();
    }
  });
});

describe('CORS & Audit IP Extraction Regression', () => {
  afterEach(() => {
    delete process.env['RATE_LIMIT_ENABLED'];
  });

  async function createProbeApp(envOverrides: Record<string, unknown>): Promise<INestApplication> {
    const validated = validateEnv(envOverrides);
    const probeConfig = {
      get: <K extends keyof ValidatedEnv>(key: K) => validated[key],
    } as ConfigService<ValidatedEnv, true>;

    const moduleRef = await Test.createTestingModule({
      controllers: [CorsAndAuditProbeController],
      providers: [
        { provide: ConfigService, useValue: probeConfig },
        { provide: APP_GUARD, useClass: RateLimitGuard },
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    return app;
  }

  it('enforces exact CORS origins, caches OPTIONS preflights for 86400s, omits cookies credentials, and skips RateLimitGuard on preflight', async () => {
    process.env['RATE_LIMIT_ENABLED'] = 'true';
    const app = await createProbeApp({
      NODE_ENV: 'test',
      TRUST_PROXY_HOPS: '1',
      CORS_ORIGINS: 'https://shop.storeside.app,https://admin.storeside.app',
    });

    try {
      const server = app.getHttpServer();

      // Allowed origin OPTIONS preflight returns 204 + exact ACAO + 24h max-age + allowed headers, never credentials: true
      const preflightRes = await request(server)
        .options('/api/v1/probe/write')
        .set('Origin', 'https://shop.storeside.app')
        .set('Access-Control-Request-Method', 'POST')
        .set(
          'Access-Control-Request-Headers',
          'Authorization,Content-Type,x-request-id,x-cart-token',
        )
        .expect(204);

      expect(preflightRes.headers['access-control-allow-origin']).toBe(
        'https://shop.storeside.app',
      );
      expect(preflightRes.headers['access-control-max-age']).toBe('86400');
      expect(preflightRes.headers['access-control-allow-credentials']).toBeUndefined();
      expect(preflightRes.headers['access-control-allow-methods']).toContain('POST');
      expect(preflightRes.headers['access-control-allow-methods']).toContain('PATCH');
      expect(preflightRes.headers['access-control-allow-headers']?.toLowerCase()).toContain(
        'authorization',
      );
      expect(preflightRes.headers['access-control-allow-headers']?.toLowerCase()).toContain(
        'x-request-id',
      );
      expect(preflightRes.headers['access-control-allow-headers']?.toLowerCase()).toContain(
        'x-cart-token',
      );
      // Express cors() handles OPTIONS before Nest guards so rate-limit headers are never added/consumed
      expect(preflightRes.headers['x-ratelimit-limit']).toBeUndefined();

      // Allowed second exact origin GET exposes only x-request-id
      const allowedGet = await request(server)
        .get('/api/v1/probe/read')
        .set('Origin', 'https://admin.storeside.app')
        .set('X-Forwarded-For', '203.0.113.15')
        .expect(200);

      expect(allowedGet.headers['access-control-allow-origin']).toBe('https://admin.storeside.app');
      expect(allowedGet.headers['access-control-allow-credentials']).toBeUndefined();
      expect(allowedGet.headers['access-control-expose-headers']).toBe('x-request-id');

      // Disallowed origins receive no Access-Control-Allow-Origin on OPTIONS or GET
      const badPreflight = await request(server)
        .options('/api/v1/probe/write')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'POST')
        .expect(204);
      expect(badPreflight.headers['access-control-allow-origin']).toBeUndefined();

      const badVercelGet = await request(server)
        .get('/api/v1/probe/read')
        .set('Origin', 'https://untrusted-tenant.vercel.app')
        .expect(200);
      expect(badVercelGet.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  it('ignores spoofed X-Forwarded-For, X-Real-IP, and Forwarded headers when extracting audit metadata', async () => {
    // Unit-level verification of extractRequestAuditMeta
    const spoofedMockReq = {
      ip: '::ffff:203.0.113.42',
      socket: { remoteAddress: '10.0.0.1' },
      header: (name: string) => {
        const lower = name.toLowerCase();
        if (lower === 'x-forwarded-for') return '1.1.1.1, 8.8.8.8';
        if (lower === 'x-real-ip') return '9.9.9.9';
        if (lower === 'forwarded') return 'for=6.6.6.6';
        if (lower === 'user-agent') return 'StoreSideTest/1.0';
        return undefined;
      },
    } as unknown as Request;

    expect(extractRequestAuditMeta(spoofedMockReq)).toEqual({
      ipAddress: '203.0.113.42',
      userAgent: 'StoreSideTest/1.0',
    });

    // Direct requests (TRUST_PROXY_HOPS=0) ignore all forwarding headers completely
    const directApp = await createProbeApp({
      NODE_ENV: 'test',
      TRUST_PROXY_HOPS: '0',
    });
    try {
      const directRes = await request(directApp.getHttpServer())
        .post('/api/v1/probe/write')
        .set('X-Forwarded-For', '198.51.100.99')
        .set('X-Real-IP', '203.0.113.55')
        .set('Forwarded', 'for=192.0.2.44')
        .expect(201);

      expect(directRes.body.data.ipAddress).toBe('127.0.0.1');
    } finally {
      await directApp.close();
    }

    // Production Cloud Run proxy (TRUST_PROXY_HOPS=1) keeps rightmost GFE-appended client IP, rejecting spoofs
    const proxyApp = await createProbeApp({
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
    try {
      const proxyRes = await request(proxyApp.getHttpServer())
        .post('/api/v1/probe/write')
        .set('X-Forwarded-For', '1.2.3.4, 8.8.8.8, ::ffff:203.0.113.10')
        .set('X-Real-IP', '9.9.9.9')
        .set('Forwarded', 'for=7.7.7.7')
        .expect(201);

      expect(proxyRes.body.data.ipAddress).toBe('203.0.113.10');
    } finally {
      await proxyApp.close();
    }
  });
});
