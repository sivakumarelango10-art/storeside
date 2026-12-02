import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import type { Response } from 'express';
import { Observable, tap } from 'rxjs';
import { RequestWithId, resolveRequestId } from './request-id.interceptor';

/**
 * Logs structured HTTP request summaries without leaking sensitive headers or payloads.
 */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<RequestWithId>();
    const res = http.getResponse<Response>();
    const requestId = resolveRequestId(req);
    const startedAt = Date.now();
    const path = req.originalUrl.split('?')[0] ?? req.originalUrl;

    return next.handle().pipe(
      tap({
        next: () => {
          this.logger.log(
            JSON.stringify({
              requestId,
              method: req.method,
              path,
              statusCode: res.statusCode,
              durationMs: Date.now() - startedAt,
            }),
          );
        },
        error: () => {
          // Error status and details are logged consistently by AllExceptionsFilter.
        },
      }),
    );
  }
}
