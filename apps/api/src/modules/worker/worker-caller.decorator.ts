import { SetMetadata } from '@nestjs/common';

export type WorkerCallerRole = 'cloud_tasks' | 'cloud_scheduler';

export const WORKER_CALLER_ROLE_KEY = 'workerCallerRole';

/**
 * Restricts an internal worker handler to a verified GCP caller role
 * (`cloud_tasks` or `cloud_scheduler`) authenticated by `WorkerOidcGuard`.
 */
export const WorkerCaller = (role: WorkerCallerRole) => SetMetadata(WORKER_CALLER_ROLE_KEY, role);
