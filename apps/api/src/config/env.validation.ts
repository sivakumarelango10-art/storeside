import { z } from 'zod';

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional(),
);

const optionalUrlString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().url().optional(),
);

const optionalEmailString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().email().optional(),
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

export type ServiceRole = 'api' | 'worker';
export type BackgroundQueueProviderMode = 'local' | 'gcp_cloud_tasks';
export type WorkerTaskAuthMode = 'gcp_oidc' | 'local_dev';

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '0.0.0.0'
  );
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'staging', 'test', 'production']).default('development'),
    SERVICE_ROLE: z.enum(['api', 'worker']).default('api'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    TRUST_PROXY_HOPS: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.coerce.number().int().min(0).max(10).optional(),
    ),
    CORS_ORIGINS: z.string().default('http://localhost:3000'),
    SWAGGER_ENABLED: booleanFlagSchema.optional(),
    DEMO_PAYMENTS_ENABLED: z
      .preprocess(
        (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
        booleanFlagSchema.optional(),
      )
      .default(false),
    RATE_LIMIT_ENABLED: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      booleanFlagSchema.optional(),
    ),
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
    DEMO_REFUND_DELAY_MS: z.coerce.number().int().min(0).max(86_400_000).default(8000),
    REFUND_POLLER_ENABLED: booleanFlagSchema.optional(),
    BACKGROUND_QUEUE_PROVIDER: z.enum(['local', 'gcp_cloud_tasks']).optional(),
    LOCAL_QUEUE_AUTO_RUN: booleanFlagSchema.optional(),
    WORKER_TASK_AUTH_MODE: z.enum(['gcp_oidc', 'local_dev']).optional(),
    WORKER_BASE_URL: optionalUrlString,
    WORKER_OIDC_AUDIENCE: optionalNonEmptyString,
    GOOGLE_CLOUD_PROJECT_ID: optionalNonEmptyString,
    GOOGLE_CLOUD_LOCATION: optionalNonEmptyString,
    GOOGLE_CLOUD_TASKS_QUEUE: optionalNonEmptyString,
    GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT: optionalEmailString,
    GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT: optionalEmailString,
    GOOGLE_OIDC_JWKS_URL: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().url().default('https://www.googleapis.com/oauth2/v3/certs'),
    ),
    GOOGLE_OIDC_JWKS: optionalNonEmptyString,
    GOOGLE_CLOUD_ACCESS_TOKEN: optionalNonEmptyString,
    GOOGLE_APPLICATION_CREDENTIALS: optionalNonEmptyString,
    OUTBOX_RECONCILE_BATCH_SIZE: z.coerce.number().int().min(1).max(200).default(25),
    OUTBOX_STALE_DISPATCH_GRACE_MS: z.coerce.number().int().min(1000).max(3_600_000).default(60000),
    OUTBOX_LEASE_DURATION_MS: z.coerce.number().int().min(1000).max(3_600_000).default(30000),
    OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).default(5),
    OUTBOX_BACKOFF_BASE_MS: z.coerce.number().int().min(100).max(300_000).default(5000),
    OUTBOX_BACKOFF_MAX_MS: z.coerce.number().int().min(1000).max(86_400_000).default(300_000),
    RAZORPAY_WEBHOOK_SECRET: optionalNonEmptyString,
    STRIPE_WEBHOOK_SECRET: optionalNonEmptyString,
    WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS: z.coerce.number().int().min(10).max(3600).default(300),
    WEBHOOK_RECOVERY_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).optional(),
    WEBHOOK_RECOVERY_BACKOFF_BASE_MS: z.coerce.number().int().min(10).max(300_000).optional(),
    WEBHOOK_RECOVERY_BACKOFF_MAX_MS: z.coerce.number().int().min(50).max(86_400_000).optional(),
    PAYMENT_STALE_PENDING_MS: z.coerce.number().int().min(1000).max(86_400_000).default(900_000),
    REFUND_STALE_PENDING_MS: z.coerce.number().int().min(1000).max(86_400_000).default(900_000),
    PAYMENT_RECONCILE_BATCH_SIZE: z.coerce.number().int().min(1).max(200).default(25),
    PAYMENT_RECONCILE_MAX_BATCHES: z.coerce.number().int().min(1).max(20).default(5),
    PAYMENT_RECONCILE_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).optional(),
    PAYMENT_RECONCILE_BACKOFF_BASE_MS: z.coerce.number().int().min(10).max(300_000).optional(),
    PAYMENT_RECONCILE_BACKOFF_MAX_MS: z.coerce.number().int().min(50).max(86_400_000).optional(),
    PAYMENT_RECONCILE_INTERVAL_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(86_400_000)
      .default(60_000),
    VERCEL_URL: optionalNonEmptyString,
    VERCEL_BRANCH_URL: optionalNonEmptyString,
    VERCEL_PROJECT_PRODUCTION_URL: optionalNonEmptyString,
  })
  .superRefine((env, ctx) => {
    const effectiveQueueProvider: BackgroundQueueProviderMode =
      env.BACKGROUND_QUEUE_PROVIDER ??
      (env.NODE_ENV === 'production' ? 'gcp_cloud_tasks' : 'local');
    const effectiveWorkerAuthMode: WorkerTaskAuthMode =
      env.WORKER_TASK_AUTH_MODE ?? (env.NODE_ENV === 'production' ? 'gcp_oidc' : 'local_dev');

    if (env.NODE_ENV === 'production') {
      if (!env.DATABASE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL is required when NODE_ENV=production',
        });
      }

      if (env.BACKGROUND_QUEUE_PROVIDER === 'local') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['BACKGROUND_QUEUE_PROVIDER'],
          message: 'BACKGROUND_QUEUE_PROVIDER cannot be local when NODE_ENV=production',
        });
      }

      if (env.WORKER_TASK_AUTH_MODE === 'local_dev') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WORKER_TASK_AUTH_MODE'],
          message: 'WORKER_TASK_AUTH_MODE cannot be local_dev when NODE_ENV=production',
        });
      }

      if (env.LOCAL_QUEUE_AUTO_RUN === true) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['LOCAL_QUEUE_AUTO_RUN'],
          message: 'LOCAL_QUEUE_AUTO_RUN cannot be true when NODE_ENV=production',
        });
      }

      if (env.GOOGLE_CLOUD_ACCESS_TOKEN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['GOOGLE_CLOUD_ACCESS_TOKEN'],
          message:
            'Static GOOGLE_CLOUD_ACCESS_TOKEN override is forbidden when NODE_ENV=production',
        });
      }

      if (env.GOOGLE_OIDC_JWKS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['GOOGLE_OIDC_JWKS'],
          message: 'Inline GOOGLE_OIDC_JWKS override is forbidden when NODE_ENV=production',
        });
      }

      if (env.SERVICE_ROLE === 'api') {
        const requiredApiVars: Array<keyof typeof env> = [
          'SUPABASE_URL',
          'SUPABASE_PUBLISHABLE_KEY',
          'SUPABASE_SECRET_KEY',
        ];
        for (const key of requiredApiVars) {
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

      if (env.WORKER_BASE_URL) {
        const parsedWorkerUrl = new URL(env.WORKER_BASE_URL);
        if (parsedWorkerUrl.protocol !== 'https:' || isLocalHostname(parsedWorkerUrl.hostname)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['WORKER_BASE_URL'],
            message: 'WORKER_BASE_URL must be a non-local HTTPS URL when NODE_ENV=production',
          });
        }
      }

      if (!env.GOOGLE_OIDC_JWKS_URL.startsWith('https://')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['GOOGLE_OIDC_JWKS_URL'],
          message: 'GOOGLE_OIDC_JWKS_URL must use HTTPS when NODE_ENV=production',
        });
      }
    }

    if (effectiveQueueProvider === 'gcp_cloud_tasks') {
      const requiredQueueVars: Array<keyof typeof env> = [
        'GOOGLE_CLOUD_PROJECT_ID',
        'GOOGLE_CLOUD_LOCATION',
        'GOOGLE_CLOUD_TASKS_QUEUE',
        'WORKER_BASE_URL',
        'WORKER_OIDC_AUDIENCE',
        'GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT',
      ];
      for (const key of requiredQueueVars) {
        if (!env[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required when BACKGROUND_QUEUE_PROVIDER=gcp_cloud_tasks`,
          });
        }
      }
    }

    if (
      effectiveWorkerAuthMode === 'gcp_oidc' &&
      (env.SERVICE_ROLE === 'worker' || env.NODE_ENV === 'production')
    ) {
      const requiredWorkerOidcVars: Array<keyof typeof env> = [
        'WORKER_OIDC_AUDIENCE',
        'GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT',
      ];
      for (const key of requiredWorkerOidcVars) {
        if (!env[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required when WORKER_TASK_AUTH_MODE=gcp_oidc`,
          });
        }
      }

      if (env.SERVICE_ROLE === 'worker' && !env.GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT'],
          message:
            'GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT is required when SERVICE_ROLE=worker and WORKER_TASK_AUTH_MODE=gcp_oidc',
        });
      }
    }
  });

export type ValidatedEnv = Omit<
  z.infer<typeof envSchema>,
  | 'TRUST_PROXY_HOPS'
  | 'CORS_ORIGINS'
  | 'SWAGGER_ENABLED'
  | 'DEMO_PAYMENTS_ENABLED'
  | 'RESERVATION_EXPIRY_ENABLED'
  | 'REFUND_POLLER_ENABLED'
  | 'BACKGROUND_QUEUE_PROVIDER'
  | 'LOCAL_QUEUE_AUTO_RUN'
  | 'WORKER_TASK_AUTH_MODE'
> & {
  TRUST_PROXY_HOPS: number;
  CORS_ORIGINS: string[];
  SWAGGER_ENABLED: boolean;
  DEMO_PAYMENTS_ENABLED: boolean;
  RESERVATION_EXPIRY_ENABLED: boolean;
  REFUND_POLLER_ENABLED: boolean;
  BACKGROUND_QUEUE_PROVIDER: BackgroundQueueProviderMode;
  LOCAL_QUEUE_AUTO_RUN: boolean;
  WORKER_TASK_AUTH_MODE: WorkerTaskAuthMode;
};

function toVercelOrigin(hostOrUrl: string | undefined): string | undefined {
  const trimmed = hostOrUrl?.trim();
  if (!trimmed) {
    return undefined;
  }
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(candidate).origin;
  } catch {
    return undefined;
  }
}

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
  const corsOrigins = new Set(
    data.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  );

  for (const vercelHost of [
    data.VERCEL_URL,
    data.VERCEL_BRANCH_URL,
    data.VERCEL_PROJECT_PRODUCTION_URL,
  ]) {
    const origin = toVercelOrigin(vercelHost);
    if (origin) {
      corsOrigins.add(origin);
    }
  }

  const isProd = data.NODE_ENV === 'production';
  const isTest = data.NODE_ENV === 'test' || Boolean(process.env['VITEST']);
  const backgroundQueueProvider: BackgroundQueueProviderMode =
    data.BACKGROUND_QUEUE_PROVIDER ?? (isProd ? 'gcp_cloud_tasks' : 'local');
  const workerTaskAuthMode: WorkerTaskAuthMode =
    data.WORKER_TASK_AUTH_MODE ?? (isProd ? 'gcp_oidc' : 'local_dev');

  return {
    ...data,
    TRUST_PROXY_HOPS: data.TRUST_PROXY_HOPS ?? (isProd ? 1 : 0),
    CORS_ORIGINS: [...corsOrigins],
    SWAGGER_ENABLED: data.SWAGGER_ENABLED ?? !isProd,
    // Fail-closed security invariant: demo payments can never be enabled in production.
    DEMO_PAYMENTS_ENABLED:
      data.NODE_ENV === 'production' ? false : data.DEMO_PAYMENTS_ENABLED === true,
    RESERVATION_EXPIRY_ENABLED: data.RESERVATION_EXPIRY_ENABLED ?? (!isProd && !isTest),
    REFUND_POLLER_ENABLED: data.REFUND_POLLER_ENABLED ?? false,
    BACKGROUND_QUEUE_PROVIDER: backgroundQueueProvider,
    LOCAL_QUEUE_AUTO_RUN:
      isProd || backgroundQueueProvider !== 'local'
        ? false
        : (data.LOCAL_QUEUE_AUTO_RUN ?? !isTest),
    WORKER_TASK_AUTH_MODE: workerTaskAuthMode,
  };
}
