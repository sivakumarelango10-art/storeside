import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';
import { ValidatedEnv } from '../../config/env.validation';
import { GoogleOidcVerifierService } from './google-oidc-verifier.service';
import { WORKER_CALLER_ROLE_KEY, WorkerCallerRole } from './worker-caller.decorator';

export interface AuthenticatedWorkerRequest extends Request {
  workerCaller?: {
    role: WorkerCallerRole;
    email: string;
    authMode: 'gcp_oidc' | 'local_dev';
  };
}

/**
 * Protects private worker endpoints with Google OIDC ID token cryptographic verification and
 * strict service-account email + audience allowlisting. Spoofable forwarding/task headers such
 * as `X-CloudTasks-*` and `X-CloudScheduler-*` are never accepted as proof of identity.
 */
@Injectable()
export class WorkerOidcGuard implements CanActivate, OnModuleInit {
  private readonly logger = new Logger(WorkerOidcGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService<ValidatedEnv, true>,
    private readonly googleOidcVerifier: GoogleOidcVerifierService,
  ) {}

  onModuleInit(): void {
    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });
    const authMode = this.configService.get('WORKER_TASK_AUTH_MODE', { infer: true });
    if (nodeEnv === 'production' && authMode !== 'gcp_oidc') {
      throw new Error('WorkerOidcGuard refuses non-gcp_oidc auth mode when NODE_ENV=production');
    }
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requiredRole = this.reflector.getAllAndOverride<WorkerCallerRole>(
      WORKER_CALLER_ROLE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredRole) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Worker endpoint caller policy is not configured',
      });
    }

    const req = context.switchToHttp().getRequest<AuthenticatedWorkerRequest>();
    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });
    const authMode = this.configService.get('WORKER_TASK_AUTH_MODE', { infer: true });

    if (authMode === 'local_dev') {
      if (nodeEnv === 'production') {
        throw new ForbiddenException({
          code: ERROR_CODES.FORBIDDEN,
          message: 'local_dev worker auth is disabled in production',
        });
      }
      req.workerCaller = {
        role: requiredRole,
        email: 'local-dev-worker@localhost',
        authMode: 'local_dev',
      };
      return true;
    }

    const bearerToken = this.extractBearerToken(req.header('authorization'));
    if (!bearerToken) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Missing or malformed worker OIDC authorization header',
      });
    }

    const expectedAudience = this.configService.get('WORKER_OIDC_AUDIENCE', { infer: true });
    if (!expectedAudience) {
      this.logger.error('WORKER_OIDC_AUDIENCE is not configured; rejecting worker request');
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Worker OIDC audience is not configured',
      });
    }

    const claims = await this.googleOidcVerifier.verifyIdToken(bearerToken, expectedAudience);

    const expectedEmail =
      requiredRole === 'cloud_tasks'
        ? this.configService.get('GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT', { infer: true })
        : this.configService.get('GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT', { infer: true });

    if (!expectedEmail) {
      this.logger.error(
        `Missing configured service account email for worker role ${requiredRole}; rejecting request`,
      );
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Authorized worker service account is not configured',
      });
    }

    if (claims.email.toLowerCase() !== expectedEmail.trim().toLowerCase()) {
      this.logger.warn(
        `Rejected worker OIDC token from unauthorized principal for role ${requiredRole}`,
      );
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Caller service account is not authorized for this worker operation',
      });
    }

    req.workerCaller = {
      role: requiredRole,
      email: claims.email,
      authMode: 'gcp_oidc',
    };

    return true;
  }

  private extractBearerToken(headerValue: string | undefined): string | null {
    if (!headerValue) {
      return null;
    }
    const parts = headerValue.trim().split(/\s+/);
    if (parts.length !== 2 || parts[0]?.toLowerCase() !== 'bearer' || !parts[1]) {
      return null;
    }
    return parts[1];
  }
}
