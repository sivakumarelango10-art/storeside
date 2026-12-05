import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(__filename);
const nodeFs = require('node:fs') as typeof import('node:fs');

function normalizePathKey(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

const API_ROOT_DIR = path.resolve(__dirname, '..');
const BLOCKED_ENV_PATHS = new Set([
  normalizePathKey(path.join(API_ROOT_DIR, '.env')),
  normalizePathKey(path.join(API_ROOT_DIR, '.env.local')),
  normalizePathKey(path.join(API_ROOT_DIR, 'prisma', '.env')),
]);

function isBlockedEnvFilePath(target: unknown): boolean {
  let filePath: string | null = null;
  if (typeof target === 'string') {
    filePath = target;
  } else if (Buffer.isBuffer(target)) {
    filePath = target.toString('utf8');
  } else if (target instanceof URL && target.protocol === 'file:') {
    filePath = fileURLToPath(target);
  }
  if (!filePath) {
    return false;
  }
  return BLOCKED_ENV_PATHS.has(normalizePathKey(filePath));
}

// Block Prisma's bundled dotenv/warnEnvConflicts loader and any accidental test dotenv calls
// from reading `apps/api/.env` or `.env.local` during Vitest execution (both on initial load
// and on subsequent `new PrismaClient()` constructor invocations).
if (process.env['NODE_ENV'] === 'test' || Boolean(process.env['VITEST'])) {
  const originalExistsSync = nodeFs.existsSync.bind(nodeFs);
  const originalReadFileSync = nodeFs.readFileSync.bind(nodeFs);

  nodeFs.existsSync = ((filePath: Parameters<typeof nodeFs.existsSync>[0]) => {
    if (isBlockedEnvFilePath(filePath)) {
      return false;
    }
    return originalExistsSync(filePath);
  }) as typeof nodeFs.existsSync;

  nodeFs.readFileSync = ((
    filePath: Parameters<typeof nodeFs.readFileSync>[0],
    options?: Parameters<typeof nodeFs.readFileSync>[1],
  ) => {
    if (isBlockedEnvFilePath(filePath)) {
      throw Object.assign(new Error('ENOENT: blocked .env read during Vitest test execution'), {
        code: 'ENOENT',
      });
    }
    return originalReadFileSync(filePath, options as never);
  }) as typeof nodeFs.readFileSync;
}

// Load @prisma/client only after the `.env` file guard is installed.
require('@prisma/client');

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
