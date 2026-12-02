import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { ValidatedEnv } from '../config/env.validation';
import { DatabaseReadinessChecker } from '../modules/health/health.service';

/**
 * Manages the Prisma PostgreSQL connection lifecycle and provides readiness checks.
 * Never runs Prisma migrations directly; Supabase SQL migrations are the canonical source of truth.
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy, DatabaseReadinessChecker
{
  private readonly logger = new Logger(PrismaService.name);
  private readonly configured: boolean;

  constructor(configService: ConfigService<ValidatedEnv, true>) {
    const databaseUrl = configService.get('DATABASE_URL', { infer: true });
    super(
      databaseUrl
        ? {
            datasources: {
              db: { url: databaseUrl },
            },
          }
        : undefined,
    );
    this.configured = Boolean(databaseUrl);
  }

  isConfigured(): boolean {
    return this.configured;
  }

  async onModuleInit(): Promise<void> {
    if (!this.configured) {
      this.logger.warn('DATABASE_URL is not configured; skipping initial database connection');
      return;
    }

    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.configured) {
      await this.$disconnect();
    }
  }

  async ping(): Promise<boolean> {
    if (!this.configured) {
      return false;
    }

    await this.$queryRaw`SELECT 1`;
    return true;
  }
}
