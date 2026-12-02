import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Request, Response } from 'express';
import { Observable } from 'rxjs';

export const REQUEST_ID_HEADER = 'x-request-id';
const SAFE_REQUEST_ID_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;

export interface RequestWithId extends Request {
  requestId?: string;
}

/**
 * Resolves or generates a per-request correlation ID and exposes it via `x-request-id`.
 */
export function resolveRequestId(req: RequestWithId): string {
  if (req.requestId) {
    return req.requestId;
  }

  const incoming = req.header(REQUEST_ID_HEADER)?.trim();
  const requestId =
    incoming && SAFE_REQUEST_ID_PATTERN.test(incoming) ? incoming : `req_${randomUUID()}`;
  req.requestId = requestId;
  return requestId;
}

/**
 * Assigns a correlation ID to every HTTP request and echoes it on the response header.
 */
@Injectable()
export class RequestIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() === 'http') {
      const http = context.switchToHttp();
      const req = http.getRequest<RequestWithId>();
      const res = http.getResponse<Response>();
      const requestId = resolveRequestId(req);
      res.setHeader(REQUEST_ID_HEADER, requestId);
    }

    return next.handle();
  }
}
