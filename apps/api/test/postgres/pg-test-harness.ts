import { PrismaClient } from '@prisma/client';

const ALLOWED_LOCAL_TEST_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  'postgres',
  'host.docker.internal',
]);

/**
 * Verifies that PostgreSQL integration tests are explicitly enabled and pointed ONLY at a
 * disposable local/CI test database — never hosted Supabase or non-test databases.
 */
export function assertSafeTestPostgresUrl(
  rawUrl: string | undefined,
  runFlag: string | undefined,
  envDatabaseUrl?: string,
): string {
  if (runFlag !== 'true') {
    throw new Error(
      'PostgreSQL integration tests refused to run: set RUN_PG_INTEGRATION_TESTS=true with an isolated test database.',
    );
  }

  if (!rawUrl || rawUrl.trim().length === 0) {
    throw new Error(
      'PostgreSQL integration tests refused to run: INTEGRATION_DATABASE_URL is not set.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('INTEGRATION_DATABASE_URL is not a valid URL.');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(`Unsupported INTEGRATION_DATABASE_URL protocol: ${parsed.protocol}`);
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host.includes('supabase.co') ||
    host.includes('supabase.com') ||
    host.includes('rappwdbklagqnnadytav')
  ) {
    throw new Error(
      `Refusing to run integration tests against hosted Supabase host "${parsed.hostname}".`,
    );
  }

  if (!ALLOWED_LOCAL_TEST_HOSTS.has(host)) {
    throw new Error(
      `Refusing to run integration tests against non-local/non-CI host "${parsed.hostname}".`,
    );
  }

  const dbName = parsed.pathname.replace(/^\//, '').toLowerCase();
  if (!dbName || !dbName.includes('test')) {
    throw new Error(
      `Refusing to run integration tests against non-test database "${dbName || '(empty)'}" (database name must contain "test").`,
    );
  }

  if (envDatabaseUrl && rawUrl.trim() === envDatabaseUrl.trim()) {
    throw new Error(
      'Refusing to run integration tests using DATABASE_URL; provide a separate isolated INTEGRATION_DATABASE_URL.',
    );
  }

  return rawUrl;
}

/**
 * Creates a standalone PrismaClient bound exclusively to the isolated integration database URL,
 * exposing `isConfigured()` to match `PrismaService` for `ReservationExpiryScheduler`.
 */
export function createIsolatedPostgresClient(integrationUrl: string): PrismaClient & {
  isConfigured: () => boolean;
} {
  const client = new PrismaClient({
    datasources: {
      db: { url: integrationUrl },
    },
  }) as PrismaClient & { isConfigured: () => boolean };

  client.isConfigured = () => true;
  return client;
}
