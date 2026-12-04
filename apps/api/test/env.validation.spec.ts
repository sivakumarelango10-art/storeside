import { describe, expect, it } from 'vitest';
import { validateEnv } from '../src/config/env.validation';

describe('validateEnv', () => {
  it('applies safe defaults in development', () => {
    const env = validateEnv({});

    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(4000);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:3000']);
    expect(env.SWAGGER_ENABLED).toBe(true);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.RESERVATION_EXPIRY_ENABLED).toBe(true);
    expect(env.RESERVATION_EXPIRY_INTERVAL_MS).toBe(60000);
    expect(env.RESERVATION_EXPIRY_BATCH_SIZE).toBe(50);
    expect(env.RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN).toBe(10);

    const testEnv = validateEnv({ NODE_ENV: 'test' });
    expect(testEnv.RESERVATION_EXPIRY_ENABLED).toBe(false);
  });

  it('parses comma-separated CORS origins and explicit SWAGGER_ENABLED flag', () => {
    const env = validateEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      CORS_ORIGINS: 'https://storeside.app, https://admin.storeside.app ',
      SWAGGER_ENABLED: 'false',
      DATABASE_URL: 'postgresql://postgres:pass@db.example.com:5432/postgres',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      SUPABASE_SECRET_KEY: 'sb_secret_test',
      SUPABASE_JWKS_URL: 'https://example.supabase.co/auth/v1/.well-known/jwks.json',
    });

    expect(env.PORT).toBe(8080);
    expect(env.CORS_ORIGINS).toEqual(['https://storeside.app', 'https://admin.storeside.app']);
    expect(env.SWAGGER_ENABLED).toBe(false);
  });

  it('disables swagger by default in production', () => {
    const env = validateEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://postgres:pass@db.example.com:5432/postgres',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      SUPABASE_SECRET_KEY: 'sb_secret_test',
      SUPABASE_JWKS_URL: 'https://example.supabase.co/auth/v1/.well-known/jwks.json',
    });

    expect(env.SWAGGER_ENABLED).toBe(false);
  });

  it('fails in production when required database or Supabase variables are missing', () => {
    expect(() => validateEnv({ NODE_ENV: 'production' })).toThrow(
      /DATABASE_URL is required when NODE_ENV=production/,
    );
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:pass@db.example.com:5432/postgres',
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
        SUPABASE_SECRET_KEY: 'sb_secret_test',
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
});
