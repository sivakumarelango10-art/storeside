import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { API_GLOBAL_PREFIX, configureApp } from './app.setup';
import { ValidatedEnv } from './config/env.validation';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    rawBody: true,
  });

  app.enableShutdownHooks();
  configureApp(app);

  const configService = app.get(ConfigService<ValidatedEnv, true>);
  const port = configService.get('PORT', { infer: true });
  const swaggerEnabled = configService.get('SWAGGER_ENABLED', { infer: true });

  await app.listen(port);

  const logger = new Logger('Bootstrap');
  logger.log(`StoreSide API listening on port ${port} (/${API_GLOBAL_PREFIX})`);
  if (swaggerEnabled) {
    logger.log(`OpenAPI docs available at /api/docs and /api/docs-json`);
  }
}

void bootstrap();
