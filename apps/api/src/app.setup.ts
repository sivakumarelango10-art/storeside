import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { RequestIdInterceptor } from './common/interceptors/request-id.interceptor';
import { createGlobalValidationPipe } from './common/pipes/validation.pipe';
import { ValidatedEnv } from './config/env.validation';

export const API_GLOBAL_PREFIX = 'api/v1';

/**
 * Builds the Swagger/OpenAPI document for the StoreSide backend API.
 */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const swaggerConfig = new DocumentBuilder()
    .setTitle('StoreSide API')
    .setDescription('Multi-tenant ecommerce SaaS backend API for StoreSide')
    .setVersion('0.1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Supabase Auth access token',
      },
      'supabase-jwt',
    )
    .build();

  return SwaggerModule.createDocument(app, swaggerConfig);
}

/**
 * Applies shared HTTP security, validation, logging, exception handling, and OpenAPI middleware.
 * Extracted for reuse between production boot and Supertest integration tests.
 */
export function configureApp(app: INestApplication): OpenAPIObject | null {
  const configService = app.get(ConfigService<ValidatedEnv, true>);
  const corsOrigins = configService.get('CORS_ORIGINS', { infer: true });
  const swaggerEnabled = configService.get('SWAGGER_ENABLED', { infer: true });
  const trustProxyHops = configService.get('TRUST_PROXY_HOPS', { infer: true });

  const httpAdapter = app.getHttpAdapter();
  const expressApp = httpAdapter?.getInstance?.() as
    { set?: (setting: string, val: unknown) => unknown } | undefined;
  expressApp?.set?.('trust proxy', trustProxyHops > 0 ? trustProxyHops : false);

  app.use(helmet());
  app.enableCors({
    origin: corsOrigins.length > 0 ? corsOrigins : false,
    credentials: false,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-request-id',
      'x-cart-token',
      'x-cart-session',
      'idempotency-key',
    ],
    exposedHeaders: ['x-request-id'],
    maxAge: 86400,
  });

  app.setGlobalPrefix(API_GLOBAL_PREFIX);
  app.useGlobalPipes(createGlobalValidationPipe());
  app.useGlobalInterceptors(new RequestIdInterceptor(), new LoggingInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());

  if (swaggerEnabled) {
    const document = buildOpenApiDocument(app);
    SwaggerModule.setup('api/docs', app, document, {
      jsonDocumentUrl: 'api/docs-json',
    });
    return document;
  }

  return null;
}
