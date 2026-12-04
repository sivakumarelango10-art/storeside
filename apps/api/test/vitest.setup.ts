// Importing @prisma/client once ensures its module-level `.env` check runs before tests
// strip env secrets so unit and mocked E2E tests stay isolated from `apps/api/.env`.
import '@prisma/client';

const ENV_KEYS_TO_CLEAR = [
  'DATABASE_URL',
  'DIRECT_URL',
  'SUPABASE_URL',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_JWKS_URL',
  'SUPABASE_JWKS',
] as const;

for (const key of ENV_KEYS_TO_CLEAR) {
  delete process.env[key];
}
