import { Inject, Injectable, Optional } from '@nestjs/common';

export const DATABASE_READINESS_CHECKER = Symbol('DATABASE_READINESS_CHECKER');

export type DatabaseCheckStatus = 'up' | 'down' | 'not_configured';

export interface DatabaseReadinessChecker {
  isConfigured?: () => boolean;
  ping(): Promise<boolean>;
}

export interface LivenessReport {
  status: 'ok';
  service: string;
  timestamp: string;
}

export interface ReadinessReport {
  status: 'ok' | 'degraded';
  service: string;
  checks: {
    database: DatabaseCheckStatus;
  };
  timestamp: string;
}

/**
 * Provides liveness and readiness status for the API service.
 */
@Injectable()
export class HealthService {
  constructor(
    @Optional()
    @Inject(DATABASE_READINESS_CHECKER)
    private readonly dbChecker?: DatabaseReadinessChecker,
  ) {}

  getLiveness(): LivenessReport {
    return {
      status: 'ok',
      service: 'storeside-api',
      timestamp: new Date().toISOString(),
    };
  }

  async getReadiness(): Promise<ReadinessReport> {
    let database: DatabaseCheckStatus = 'not_configured';

    if (this.dbChecker && (this.dbChecker.isConfigured?.() ?? true)) {
      try {
        const healthy = await this.dbChecker.ping();
        database = healthy ? 'up' : 'down';
      } catch {
        database = 'down';
      }
    }

    return {
      status: database === 'down' ? 'degraded' : 'ok',
      service: 'storeside-api',
      checks: { database },
      timestamp: new Date().toISOString(),
    };
  }
}
