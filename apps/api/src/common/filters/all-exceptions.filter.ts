import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { ERROR_CODES, ErrorCode } from '../constants/error-codes';
import { ApiErrorResponseDto, ErrorDetailDto } from '../dto/api-response.dto';
import {
  REQUEST_ID_HEADER,
  RequestWithId,
  resolveRequestId,
} from '../interceptors/request-id.interceptor';

interface ExceptionMappingResult {
  status: number;
  code: ErrorCode;
  message: string;
  details?: ErrorDetailDto[];
}

interface PrismaLikeError {
  code?: string;
  meta?: Record<string, unknown>;
}

const HTTP_STATUS_TO_ERROR_CODE: Record<number, ErrorCode> = {
  [HttpStatus.BAD_REQUEST]: ERROR_CODES.BAD_REQUEST,
  [HttpStatus.UNAUTHORIZED]: ERROR_CODES.UNAUTHORIZED,
  [HttpStatus.FORBIDDEN]: ERROR_CODES.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: ERROR_CODES.NOT_FOUND,
  [HttpStatus.CONFLICT]: ERROR_CODES.CONFLICT,
  [HttpStatus.PAYLOAD_TOO_LARGE]: ERROR_CODES.PAYLOAD_TOO_LARGE,
  [HttpStatus.TOO_MANY_REQUESTS]: ERROR_CODES.TOO_MANY_REQUESTS,
  [HttpStatus.SERVICE_UNAVAILABLE]: ERROR_CODES.SERVICE_UNAVAILABLE,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isErrorDetailArray(value: unknown): value is ErrorDetailDto[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        isRecord(item) && typeof item['field'] === 'string' && typeof item['issue'] === 'string',
    )
  );
}

function mapHttpException(exception: HttpException): ExceptionMappingResult {
  const status = exception.getStatus();
  const rawResponse = exception.getResponse();
  const fallbackCode = HTTP_STATUS_TO_ERROR_CODE[status] ?? ERROR_CODES.INTERNAL_SERVER_ERROR;

  if (typeof rawResponse === 'string') {
    return { status, code: fallbackCode, message: rawResponse };
  }

  if (isRecord(rawResponse)) {
    const code =
      typeof rawResponse['code'] === 'string' ? (rawResponse['code'] as ErrorCode) : fallbackCode;
    const rawMessage = rawResponse['message'];
    const message = Array.isArray(rawMessage)
      ? rawMessage.join('; ')
      : typeof rawMessage === 'string'
        ? rawMessage
        : exception.message;
    const details = isErrorDetailArray(rawResponse['details']) ? rawResponse['details'] : undefined;

    return { status, code, message, details };
  }

  return { status, code: fallbackCode, message: exception.message };
}

function mapPrismaLikeError(exception: unknown): ExceptionMappingResult | null {
  if (!isRecord(exception)) {
    return null;
  }

  const err = exception as PrismaLikeError;
  if (typeof err.code !== 'string' || !err.code.startsWith('P2')) {
    return null;
  }

  switch (err.code) {
    case 'P2002':
      return {
        status: HttpStatus.CONFLICT,
        code: ERROR_CODES.CONFLICT,
        message: 'A record with the same unique value already exists',
      };
    case 'P2003':
      return {
        status: HttpStatus.BAD_REQUEST,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Referenced resource does not exist',
      };
    case 'P2025':
      return {
        status: HttpStatus.NOT_FOUND,
        code: ERROR_CODES.NOT_FOUND,
        message: 'Requested record was not found',
      };
    default:
      return null;
  }
}

/**
 * Global exception filter returning sanitized, consistent `{ error }` payloads with correlation IDs.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      throw exception;
    }

    const http = host.switchToHttp();
    const req = http.getRequest<RequestWithId>();
    const res = http.getResponse<Response>();
    const requestId = resolveRequestId(req);
    res.setHeader(REQUEST_ID_HEADER, requestId);

    const mapped = this.resolveMapping(exception);
    const path = req.originalUrl.split('?')[0] ?? req.originalUrl;

    if (mapped.status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        JSON.stringify({
          requestId,
          method: req.method,
          path,
          statusCode: mapped.status,
          code: mapped.code,
          error: exception instanceof Error ? exception.message : 'Unknown error',
        }),
        exception instanceof Error ? exception.stack : undefined,
      );
    } else {
      this.logger.warn(
        JSON.stringify({
          requestId,
          method: req.method,
          path,
          statusCode: mapped.status,
          code: mapped.code,
          message: mapped.message,
        }),
      );
    }

    const body: ApiErrorResponseDto = {
      error: {
        code: mapped.code,
        message: mapped.message,
        ...(mapped.details ? { details: mapped.details } : {}),
        requestId,
      },
    };

    res.status(mapped.status).json(body);
  }

  private resolveMapping(exception: unknown): ExceptionMappingResult {
    if (exception instanceof HttpException) {
      return mapHttpException(exception);
    }

    if (isRecord(exception) && exception['type'] === 'entity.parse.failed') {
      return {
        status: HttpStatus.BAD_REQUEST,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Malformed JSON request body',
      };
    }

    const prismaMapped = mapPrismaLikeError(exception);
    if (prismaMapped) {
      return prismaMapped;
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ERROR_CODES.INTERNAL_SERVER_ERROR,
      message: 'An unexpected internal error occurred',
    };
  }
}
