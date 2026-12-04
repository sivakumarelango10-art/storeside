import { describe, expect, it } from 'vitest';
import { assertSafeTestPostgresUrl } from './postgres/pg-test-harness';

describe('PostgreSQL Integration Test Safety Guard', () => {
  it('refuses to run without explicit RUN_PG_INTEGRATION_TESTS=true flag', () => {
    expect(() =>
      assertSafeTestPostgresUrl(
        'postgresql://postgres:pass@localhost:5432/storeside_test',
        undefined,
      ),
    ).toThrow(/RUN_PG_INTEGRATION_TESTS=true/);
  });

  it('blocks hosted Supabase hosts and project refs unconditionally', () => {
    expect(() =>
      assertSafeTestPostgresUrl(
        'postgresql://postgres:pass@db.rappwdbklagqnnadytav.supabase.co:5432/postgres_test',
        'true',
      ),
    ).toThrow(/hosted Supabase/);

    expect(() =>
      assertSafeTestPostgresUrl(
        'postgresql://postgres:pass@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres_test',
        'true',
      ),
    ).toThrow(/hosted Supabase/);
  });

  it('blocks non-local hosts, non-test database names, and matching DATABASE_URL', () => {
    expect(() =>
      assertSafeTestPostgresUrl(
        'postgresql://postgres:pass@prod-db.internal:5432/storeside_test',
        'true',
      ),
    ).toThrow(/non-local\/non-CI host/);

    expect(() =>
      assertSafeTestPostgresUrl('postgresql://postgres:pass@localhost:5432/storeside_prod', 'true'),
    ).toThrow(/non-test database/);

    const localUrl = 'postgresql://postgres:pass@localhost:5432/storeside_test';
    expect(() => assertSafeTestPostgresUrl(localUrl, 'true', localUrl)).toThrow(
      /using DATABASE_URL/,
    );
  });

  it('allows isolated localhost and CI service test databases', () => {
    const localUrl = 'postgresql://postgres:storeside_test_password@localhost:5432/storeside_test';
    const ciUrl = 'postgresql://postgres:storeside_test_password@postgres:5432/storeside_test';
    expect(assertSafeTestPostgresUrl(localUrl, 'true', 'postgresql://other/db')).toBe(localUrl);
    expect(assertSafeTestPostgresUrl(ciUrl, 'true', 'postgresql://other/db')).toBe(ciUrl);
  });
});
