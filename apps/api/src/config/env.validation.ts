import { z } from 'zod';

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional(),
);

const optionalUrlString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().url().optional(),
);

const booleanFlagSchema = z.preprocess((value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return value;
}, z.boolean());

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'staging', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CORS_ORIGINS: z.string().default('http://localhost:3000'),
    SWAGGER_ENABLED: booleanFlagSchema.optional(),
    DEMO_PAYMENTS_ENABLED: z
      .preprocess(
        (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
        booleanFlagSchema.optional(),
      )
      .default(false),
    LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
    DATABASE_URL: optionalNonEmptyString,
    DIRECT_URL: optionalNonEmptyString,
    SUPABASE_URL: optionalUrlString,
    SUPABASE_PUBLISHABLE_KEY: optionalNonEmptyString,
    SUPABASE_SECRET_KEY: optionalNonEmptyString,
    SUPABASE_JWKS_URL: optionalUrlString,
    SUPABASE_JWKS: optionalNonEmptyString,
    SUPABASE_STORAGE_BUCKET_MEDIA: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).default('product-media'),
    ),
    RESERVATION_EXPIRY_ENABLED: booleanFlagSchema.optional(),
    RESERVATION_EXPIRY_INTERVAL_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
    RESERVATION_EXPIRY_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(50),
    RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN: z.coerce.number().int().min(1).max(100).default(10),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      const requiredInProd: Array<keyof typeof env> = [
        'DATABASE_URL',
        'SUPABASE_URL',
        'SUPABASE_PUBLISHABLE_KEY',
        'SUPABASE_SECRET_KEY',
      ];
      for (const key of requiredInProd) {
        if (!env[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required when NODE_ENV=production`,
          });
        }
      }
      if (!env.SUPABASE_JWKS_URL && !env.SUPABASE_JWKS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SUPABASE_JWKS_URL'],
          message: 'SUPABASE_JWKS_URL or SUPABASE_JWKS is required when NODE_ENV=production',
        });
      }
    }
  });

export type ValidatedEnv = Omit<
  z.infer<typeof envSchema>,
  'CORS_ORIGINS' | 'SWAGGER_ENABLED' | 'DEMO_PAYMENTS_ENABLED' | 'RESERVATION_EXPIRY_ENABLED'
> & {
  CORS_ORIGINS: string[];
  SWAGGER_ENABLED: boolean;
  DEMO_PAYMENTS_ENABLED: boolean;
  RESERVATION_EXPIRY_ENABLED: boolean;
};

/**
 * Validates process environment variables at application boot and normalizes derived flags.
 */
export function validateEnv(config: Record<string, unknown>): ValidatedEnv {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  const data = parsed.data;
  const corsOrigins = data.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  return {
    ...data,
    CORS_ORIGINS: corsOrigins,
    SWAGGER_ENABLED: data.SWAGGER_ENABLED ?? data.NODE_ENV !== 'production',
    // Fail-closed security invariant: demo payments can never be enabled in production.
    DEMO_PAYMENTS_ENABLED:
      data.NODE_ENV === 'production' ? false : data.DEMO_PAYMENTS_ENABLED === true,
    RESERVATION_EXPIRY_ENABLED: data.RESERVATION_EXPIRY_ENABLED ?? data.NODE_ENV !== 'test',
  };
}
