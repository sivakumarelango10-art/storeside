import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { validateEnv } from '../config/env.validation';
import { PrismaModule } from '../database/prisma.module';
import { AuditModule } from './audit/audit.module';
import { BackgroundQueueModule } from './background-queue/background-queue.module';
import { HealthModule } from './health/health.module';
import { InventoryCoreModule } from './inventory/inventory-core.module';
import { PaymentsModule } from './payments/payments.module';
import { WorkerOidcGuard } from './worker/worker-oidc.guard';
import { WorkerModule } from './worker/worker.module';

/**
 * Isolated NestJS root module for the private Cloud Run Worker service.
 * Exposes health checks and `/api/v1/internal/worker/*` only — no public storefront,
 * seller, or admin routes are mounted on the worker service.
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: process.env.NODE_ENV === 'test',
      envFilePath: ['.env.local', '.env'],
      validate: (config) =>
        validateEnv({
          ...config,
          SERVICE_ROLE: config['SERVICE_ROLE'] ?? 'worker',
        }),
    }),
    PrismaModule,
    AuditModule,
    HealthModule,
    PaymentsModule,
    InventoryCoreModule,
    BackgroundQueueModule,
    WorkerModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: WorkerOidcGuard }],
})
export class WorkerAppModule {}
