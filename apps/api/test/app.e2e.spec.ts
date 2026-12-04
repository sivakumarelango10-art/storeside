import { Body, Controller, INestApplication, Post } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { IsNumber, IsString, Min } from 'class-validator';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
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

  it('GET /api/docs-json serves OpenAPI document with /api/v1/health path', async () => {
    const res = await request(app.getHttpServer()).get('/api/docs-json').expect(200);

    expect(res.body.openapi).toBeDefined();
    expect(res.body.info.title).toBe('StoreSide API');
    expect(res.body.paths['/api/v1/health']).toBeDefined();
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
      imports: [ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })],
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
      imports: [ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })],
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
