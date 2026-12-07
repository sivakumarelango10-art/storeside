import { HttpException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { ERROR_CODES } from '../../common/constants/error-codes';

export const DEFAULT_GATEWAY_TIMEOUT_MS = 15_000;

export class GatewayTimeoutError extends ServiceUnavailableException {
  constructor(provider: string, operationName: string, timeoutMs: number) {
    super({
      code: ERROR_CODES.SERVICE_UNAVAILABLE,
      message: `Payment gateway "${provider}" timed out after ${timeoutMs}ms during ${operationName}`,
    });
  }
}

/**
 * Classifies gateway/network failures into transient retryable vs terminal non-retryable errors.
 */
export function isRetryableGatewayError(error: unknown): boolean {
  if (error instanceof GatewayTimeoutError) {
    return true;
  }

  if (error instanceof HttpException) {
    const status = error.getStatus();
    return (
      status === HttpStatus.REQUEST_TIMEOUT ||
      status === HttpStatus.TOO_MANY_REQUESTS ||
      status >= HttpStatus.INTERNAL_SERVER_ERROR
    );
  }

  if (error && typeof error === 'object') {
    const code = (error as { code?: unknown }).code;
    if (
      code === 'ETIMEDOUT' ||
      code === 'ECONNRESET' ||
      code === 'ECONNREFUSED' ||
      code === 'EAI_AGAIN' ||
      code === 'UND_ERR_CONNECT_TIMEOUT'
    ) {
      return true;
    }
    const statusCode =
      (error as { statusCode?: unknown; status?: unknown }).statusCode ??
      (error as { status?: unknown }).status;
    if (typeof statusCode === 'number') {
      return statusCode === 408 || statusCode === 429 || statusCode >= 500;
    }
  }

  // Generic uncaught network/runtime errors default to retryable unless explicitly 4xx.
  return true;
}

/**
 * Executes an external payment gateway call outside any database transaction with a hard timeout
 * so hung provider sockets never pin database locks or worker slots indefinitely.
 */
export async function executeGatewayWithTimeout<T>(
  operation: () => Promise<T>,
  options: {
    timeoutMs?: number;
    provider: string;
    operationName: string;
  },
): Promise<T> {
  const timeoutMs =
    typeof options.timeoutMs === 'number' &&
    Number.isFinite(options.timeoutMs) &&
    options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_GATEWAY_TIMEOUT_MS;

  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new GatewayTimeoutError(options.provider, options.operationName, timeoutMs));
        }, timeoutMs);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
