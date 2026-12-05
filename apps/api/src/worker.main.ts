import { INestApplication, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { API_GLOBAL_PREFIX, configureApp } from './app.setup';
import { ValidatedEnv } from './config/env.validation';
import { WorkerAppModule } from './modules/worker.app.module';

/**
 * Creates the private background worker NestJS application with graceful SIGTERM shutdown hooks.
 */
export async function createWorkerApp(): Promise<INestApplication> {
  if (!process.env['SERVICE_ROLE']) {
    process.env['SERVICE_ROLE'] = 'worker';
  }
  if (!process.env['PORT']) {
    process.env['PORT'] = '4001';
  }

  const app = await NestFactory.create(WorkerAppModule, { bufferLogs: true });
  app.enableShutdownHooks();
  configureApp(app);
  return app;
}

/**
 * Boots the Cloud Run worker HTTP server and binds process termination hooks.
 */
export async function bootstrapWorker(): Promise<void> {
  const app = await createWorkerApp();
  const configService = app.get(ConfigService<ValidatedEnv, true>);
  const port = Number(process.env['PORT'] ?? configService.get('PORT', { infer: true }));

  await app.listen(port);
  const logger = new Logger('WorkerBootstrap');
  logger.log(
    `StoreSide private worker listening on port ${port} (/${API_GLOBAL_PREFIX}/internal/worker)`,
  );
}

if (!process.env['VITEST'] && typeof require !== 'undefined' && require.main === module) {
  void bootstrapWorker();
}
