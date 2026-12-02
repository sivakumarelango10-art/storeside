import { ArgumentsHost, BadRequestException, HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ERROR_CODES } from '../src/common/constants/error-codes';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';

function createMockHost(incomingRequestId?: string) {
  const statusFn = vi.fn().mockReturnThis();
  const jsonFn = vi.fn();
  const setHeaderFn = vi.fn();

  const req = {
    method: 'POST',
    originalUrl: '/api/v1/test?foo=bar',
    header: (name: string) => (name === 'x-request-id' ? incomingRequestId : undefined),
  };

  const res = {
    setHeader: setHeaderFn,
    status: statusFn,
    json: jsonFn,
  };

  const host = {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as unknown as ArgumentsHost;

  return { host, statusFn, jsonFn, setHeaderFn };
}

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();

  it('formats HttpException with custom code and validation details', () => {
    const { host, statusFn, jsonFn, setHeaderFn } = createMockHost('req-custom-123');
    const exception = new BadRequestException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Request validation failed',
      details: [{ field: 'price', issue: 'price must not be less than 0' }],
    });

    filter.catch(exception, host);

    expect(setHeaderFn).toHaveBeenCalledWith('x-request-id', 'req-custom-123');
    expect(statusFn).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(jsonFn).toHaveBeenCalledWith({
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [{ field: 'price', issue: 'price must not be less than 0' }],
        requestId: 'req-custom-123',
      },
    });
  });

  it('maps Prisma P2002 unique violation to 409 CONFLICT', () => {
    const { host, statusFn, jsonFn } = createMockHost();
    filter.catch({ code: 'P2002' }, host);

    expect(statusFn).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(jsonFn).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ERROR_CODES.CONFLICT,
        }),
      }),
    );
  });

  it('sanitizes unexpected errors as 500 INTERNAL_SERVER_ERROR', () => {
    const { host, statusFn, jsonFn } = createMockHost();
    filter.catch(new Error('sensitive connection string leak'), host);

    expect(statusFn).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const payload = jsonFn.mock.calls[0]?.[0] as { error: { code: string; message: string } };
    expect(payload.error.code).toBe(ERROR_CODES.INTERNAL_SERVER_ERROR);
    expect(payload.error.message).toBe('An unexpected internal error occurred');
  });
});
