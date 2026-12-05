import { describe, expect, it } from 'vitest';
import { validateEnv } from '../src/config/env.validation';

const BASE_PROD_GCP_ENV = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://postgres:pass@db.example.com:5432/postgres',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  SUPABASE_SECRET_KEY: 'sb_secret_test',
  SUPABASE_JWKS_URL: 'https://example.supabase.co/auth/v1/.well-known/jwks.json',
  BACKGROUND_QUEUE_PROVIDER: 'gcp_cloud_tasks',
  WORKER_TASK_AUTH_MODE: 'gcp_oidc',
  GOOGLE_CLOUD_PROJECT_ID: 'storeside-prod',
  GOOGLE_CLOUD_LOCATION: 'us-central1',
  GOOGLE_CLOUD_TASKS_QUEUE: 'storeside-refund-queue',
  WORKER_BASE_URL: 'https://storeside-worker-abc-uc.a.run.app',
  WORKER_OIDC_AUDIENCE: 'https://storeside-worker-abc-uc.a.run.app',
  GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT: 'storeside-tasks@storeside-prod.iam.gserviceaccount.com',
  GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT:
    'storeside-scheduler@storeside-prod.iam.gserviceaccount.com',
} as const;

describe('validateEnv', () => {
  it('applies safe local defaults in development and test without GCP credentials', () => {
    const devEnv = validateEnv({});

    expect(devEnv.NODE_ENV).toBe('development');
    expect(devEnv.SERVICE_ROLE).toBe('api');
    expect(devEnv.PORT).toBe(4000);
    expect(devEnv.TRUST_PROXY_HOPS).toBe(0);
    expect(devEnv.CORS_ORIGINS).toEqual(['http://localhost:3000']);
    expect(devEnv.SWAGGER_ENABLED).toBe(true);
    expect(devEnv.DEMO_PAYMENTS_ENABLED).toBe(false);
    expect(devEnv.LOG_LEVEL).toBe('info');
    expect(devEnv.BACKGROUND_QUEUE_PROVIDER).toBe('local');
    expect(devEnv.WORKER_TASK_AUTH_MODE).toBe('local_dev');
    expect(devEnv.REFUND_POLLER_ENABLED).toBe(false);
    expect(devEnv.RESERVATION_EXPIRY_INTERVAL_MS).toBe(60000);
    expect(devEnv.RESERVATION_EXPIRY_BATCH_SIZE).toBe(50);
    expect(devEnv.RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN).toBe(10);

    const testEnv = validateEnv({ NODE_ENV: 'test' });
    expect(testEnv.TRUST_PROXY_HOPS).toBe(0);
    expect(testEnv.DEMO_PAYMENTS_ENABLED).toBe(false);
    expect(testEnv.RESERVATION_EXPIRY_ENABLED).toBe(false);
    expect(testEnv.LOCAL_QUEUE_AUTO_RUN).toBe(false);
    expect(testEnv.BACKGROUND_QUEUE_PROVIDER).toBe('local');
  });

  it('enforces fail-closed DEMO_PAYMENTS_ENABLED rules across staging and production', () => {
    const stagingDefault = validateEnv({ NODE_ENV: 'staging' });
    expect(stagingDefault.NODE_ENV).toBe('staging');
    expect(stagingDefault.DEMO_PAYMENTS_ENABLED).toBe(false);

    const stagingDisabled = validateEnv({
      NODE_ENV: 'staging',
      DEMO_PAYMENTS_ENABLED: 'false',
    });
    expect(stagingDisabled.DEMO_PAYMENTS_ENABLED).toBe(false);

    const stagingEnabled = validateEnv({
      NODE_ENV: 'staging',
      DEMO_PAYMENTS_ENABLED: 'true',
    });
    expect(stagingEnabled.DEMO_PAYMENTS_ENABLED).toBe(true);

    const stagingEmpty = validateEnv({
      NODE_ENV: 'staging',
      DEMO_PAYMENTS_ENABLED: '   ',
    });
    expect(stagingEmpty.DEMO_PAYMENTS_ENABLED).toBe(false);

    // Production must force DEMO_PAYMENTS_ENABLED=false even when explicitly true.
    const prodForcedFalse = validateEnv({
      ...BASE_PROD_GCP_ENV,
      DEMO_PAYMENTS_ENABLED: 'true',
    });
    expect(prodForcedFalse.DEMO_PAYMENTS_ENABLED).toBe(false);

    expect(() =>
      validateEnv({
        NODE_ENV: 'staging',
        DEMO_PAYMENTS_ENABLED: 'invalid-bool',
      }),
    ).toThrow(/Invalid environment configuration/);
  });

  it('parses comma-separated CORS origins and explicit SWAGGER_ENABLED flag', () => {
    const env = validateEnv({
      ...BASE_PROD_GCP_ENV,
      PORT: '8080',
      CORS_ORIGINS: ' https://storeside.app , https://admin.storeside.app , ',
      SWAGGER_ENABLED: 'false',
    });

    expect(env.PORT).toBe(8080);
    expect(env.CORS_ORIGINS).toEqual(['https://storeside.app', 'https://admin.storeside.app']);
    expect(env.SWAGGER_ENABLED).toBe(false);
  });

  it('disables swagger, local queue auto-run, and polling intervals by default in production', () => {
    const env = validateEnv(BASE_PROD_GCP_ENV);

    expect(env.SWAGGER_ENABLED).toBe(false);
    expect(env.TRUST_PROXY_HOPS).toBe(1);
    expect(env.RESERVATION_EXPIRY_ENABLED).toBe(false);
    expect(env.REFUND_POLLER_ENABLED).toBe(false);
    expect(env.LOCAL_QUEUE_AUTO_RUN).toBe(false);
    expect(env.BACKGROUND_QUEUE_PROVIDER).toBe('gcp_cloud_tasks');
    expect(env.WORKER_TASK_AUTH_MODE).toBe('gcp_oidc');
  });

  it('rejects local queue fallback and local_dev auth bypass in production', () => {
    expect(() =>
      validateEnv({
        ...BASE_PROD_GCP_ENV,
        BACKGROUND_QUEUE_PROVIDER: 'local',
      }),
    ).toThrow(/BACKGROUND_QUEUE_PROVIDER cannot be local when NODE_ENV=production/);

    expect(() =>
      validateEnv({
        ...BASE_PROD_GCP_ENV,
        WORKER_TASK_AUTH_MODE: 'local_dev',
      }),
    ).toThrow(/WORKER_TASK_AUTH_MODE cannot be local_dev when NODE_ENV=production/);

    expect(() =>
      validateEnv({
        ...BASE_PROD_GCP_ENV,
        LOCAL_QUEUE_AUTO_RUN: 'true',
      }),
    ).toThrow(/LOCAL_QUEUE_AUTO_RUN cannot be true when NODE_ENV=production/);

    expect(() =>
      validateEnv({
        ...BASE_PROD_GCP_ENV,
        GOOGLE_OIDC_JWKS: '{"keys":[]}',
      }),
    ).toThrow(/GOOGLE_OIDC_JWKS override is forbidden when NODE_ENV=production/);
  });

  it('requires Cloud Tasks and role-specific worker OIDC configuration in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: BASE_PROD_GCP_ENV.DATABASE_URL,
        SUPABASE_URL: BASE_PROD_GCP_ENV.SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY: BASE_PROD_GCP_ENV.SUPABASE_PUBLISHABLE_KEY,
        SUPABASE_SECRET_KEY: BASE_PROD_GCP_ENV.SUPABASE_SECRET_KEY,
        SUPABASE_JWKS_URL: BASE_PROD_GCP_ENV.SUPABASE_JWKS_URL,
      }),
    ).toThrow(/GOOGLE_CLOUD_PROJECT_ID is required when BACKGROUND_QUEUE_PROVIDER=gcp_cloud_tasks/);

    expect(() =>
      validateEnv({
        ...BASE_PROD_GCP_ENV,
        WORKER_BASE_URL: 'http://localhost:4001',
      }),
    ).toThrow(/WORKER_BASE_URL must be a non-local HTTPS URL when NODE_ENV=production/);

    // API service does NOT invoke scheduler routes, so GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT is optional
    const { GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT: _omittedSchedulerSa, ...apiWithoutScheduler } =
      BASE_PROD_GCP_ENV;
    const apiProdEnv = validateEnv({
      ...apiWithoutScheduler,
      SERVICE_ROLE: 'api',
    });
    expect(apiProdEnv.SERVICE_ROLE).toBe('api');
    expect(apiProdEnv.GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT).toBe(
      BASE_PROD_GCP_ENV.GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT,
    );

    // API service MUST still require GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT
    const { GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT: _omittedTasksSa, ...apiWithoutTasks } =
      apiWithoutScheduler;
    expect(() =>
      validateEnv({
        ...apiWithoutTasks,
        SERVICE_ROLE: 'api',
      }),
    ).toThrow(/GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT is required/);

    // Worker service MUST require GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT when gcp_oidc is active
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        SERVICE_ROLE: 'worker',
        DATABASE_URL: BASE_PROD_GCP_ENV.DATABASE_URL,
        BACKGROUND_QUEUE_PROVIDER: 'gcp_cloud_tasks',
        WORKER_TASK_AUTH_MODE: 'gcp_oidc',
        GOOGLE_CLOUD_PROJECT_ID: BASE_PROD_GCP_ENV.GOOGLE_CLOUD_PROJECT_ID,
        GOOGLE_CLOUD_LOCATION: BASE_PROD_GCP_ENV.GOOGLE_CLOUD_LOCATION,
        GOOGLE_CLOUD_TASKS_QUEUE: BASE_PROD_GCP_ENV.GOOGLE_CLOUD_TASKS_QUEUE,
        WORKER_BASE_URL: BASE_PROD_GCP_ENV.WORKER_BASE_URL,
        WORKER_OIDC_AUDIENCE: BASE_PROD_GCP_ENV.WORKER_OIDC_AUDIENCE,
        GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT: BASE_PROD_GCP_ENV.GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT,
      }),
    ).toThrow(
      /GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT is required when SERVICE_ROLE=worker and WORKER_TASK_AUTH_MODE=gcp_oidc/,
    );

    expect(() =>
      validateEnv({
        NODE_ENV: 'development',
        SERVICE_ROLE: 'worker',
        WORKER_TASK_AUTH_MODE: 'gcp_oidc',
        WORKER_OIDC_AUDIENCE: BASE_PROD_GCP_ENV.WORKER_OIDC_AUDIENCE,
        GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT: BASE_PROD_GCP_ENV.GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT,
      }),
    ).toThrow(
      /GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT is required when SERVICE_ROLE=worker and WORKER_TASK_AUTH_MODE=gcp_oidc/,
    );

    expect(() =>
      validateEnv({
        ...BASE_PROD_GCP_ENV,
        SERVICE_ROLE: 'worker',
        WORKER_TASK_AUTH_MODE: 'local_dev',
      }),
    ).toThrow(/WORKER_TASK_AUTH_MODE cannot be local_dev when NODE_ENV=production/);
  });

  it('validates and normalizes TRUST_PROXY_HOPS safely across environments', () => {
    expect(validateEnv({ ...BASE_PROD_GCP_ENV, TRUST_PROXY_HOPS: '' }).TRUST_PROXY_HOPS).toBe(1);
    expect(validateEnv({ ...BASE_PROD_GCP_ENV, TRUST_PROXY_HOPS: '2' }).TRUST_PROXY_HOPS).toBe(2);
    expect(validateEnv({ ...BASE_PROD_GCP_ENV, TRUST_PROXY_HOPS: '0' }).TRUST_PROXY_HOPS).toBe(0);
    expect(validateEnv({ TRUST_PROXY_HOPS: '' }).TRUST_PROXY_HOPS).toBe(0);

    expect(() => validateEnv({ TRUST_PROXY_HOPS: '-1' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => validateEnv({ TRUST_PROXY_HOPS: '11' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => validateEnv({ TRUST_PROXY_HOPS: 'not-a-number' })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('fails in production when required database or Supabase API variables are missing', () => {
    expect(() => validateEnv({ NODE_ENV: 'production' })).toThrow(
      /DATABASE_URL is required when NODE_ENV=production/,
    );
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: BASE_PROD_GCP_ENV.DATABASE_URL,
        SUPABASE_URL: BASE_PROD_GCP_ENV.SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY: BASE_PROD_GCP_ENV.SUPABASE_PUBLISHABLE_KEY,
        SUPABASE_SECRET_KEY: BASE_PROD_GCP_ENV.SUPABASE_SECRET_KEY,
      }),
    ).toThrow(/SUPABASE_JWKS_URL or SUPABASE_JWKS is required when NODE_ENV=production/);
  });

  it('fails when PORT, SUPABASE_URL, or SUPABASE_JWKS_URL is invalid', () => {
    expect(() => validateEnv({ PORT: '99999' })).toThrow(/Invalid environment configuration/);
    expect(() => validateEnv({ SUPABASE_URL: 'not-a-url' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => validateEnv({ SUPABASE_JWKS_URL: 'not-a-url' })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('appends Vercel preview and production origins to CORS_ORIGINS when present', () => {
    const env = validateEnv({
      ...BASE_PROD_GCP_ENV,
      CORS_ORIGINS: 'https://custom.storeside.app',
      VERCEL_URL: 'storeside-git-dev.vercel.app',
      VERCEL_PROJECT_PRODUCTION_URL: 'storeside.vercel.app',
    });

    expect(env.CORS_ORIGINS).toContain('https://custom.storeside.app');
    expect(env.CORS_ORIGINS).toContain('https://storeside-git-dev.vercel.app');
    expect(env.CORS_ORIGINS).toContain('https://storeside.vercel.app');
  });
});
