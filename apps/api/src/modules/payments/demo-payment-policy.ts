import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { ValidatedEnv } from '../../config/env.validation';

const ALLOWED_DEMO_ENVIRONMENTS = new Set(['development', 'staging', 'test']);

export interface DemoPaymentConfigInput {
  nodeEnv?: unknown;
  demoPaymentsEnabled?: unknown;
}

/**
 * Evaluates whether simulated demo payments are permitted under fail-closed rules:
 * - Disabled by default (`false`).
 * - Always rejected when `NODE_ENV` is `'production'` or unknown/invalid.
 * - Permitted only in `development`, `staging`, or `test` when `DEMO_PAYMENTS_ENABLED === true`.
 */
export function isDemoPaymentsAllowed(
  configService?: Pick<ConfigService<ValidatedEnv, true>, 'get'>,
  override?: DemoPaymentConfigInput,
): boolean {
  let rawNodeEnv: unknown;
  let rawFlag: unknown;

  if (override) {
    rawNodeEnv = override.nodeEnv;
    rawFlag = override.demoPaymentsEnabled;
  } else if (configService) {
    try {
      rawNodeEnv = configService.get('NODE_ENV', { infer: true });
      rawFlag = configService.get('DEMO_PAYMENTS_ENABLED', { infer: true });
    } catch {
      return false;
    }
  } else {
    return false;
  }

  if (typeof rawNodeEnv !== 'string') {
    return false;
  }

  const normalizedEnv = rawNodeEnv.trim().toLowerCase();
  if (normalizedEnv === 'production' || !ALLOWED_DEMO_ENVIRONMENTS.has(normalizedEnv)) {
    return false;
  }

  if (rawFlag === true) {
    return true;
  }

  if (typeof rawFlag === 'string' && rawFlag.trim().toLowerCase() === 'true') {
    return true;
  }

  return false;
}

/**
 * Enforces the server-side demo payment gate, failing closed with `403 DEMO_PAYMENTS_DISABLED`.
 */
export function assertDemoPaymentsEnabled(
  configService?: Pick<ConfigService<ValidatedEnv, true>, 'get'>,
  override?: DemoPaymentConfigInput,
): void {
  if (!isDemoPaymentsAllowed(configService, override)) {
    throw new ForbiddenException({
      code: ERROR_CODES.DEMO_PAYMENTS_DISABLED,
      message: 'Simulated demo payments are disabled in this environment',
    });
  }
}
