import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createSign } from 'crypto';
import { readFileSync } from 'fs';
import { ValidatedEnv } from '../../config/env.validation';
import {
  BackgroundQueueProvider,
  buildCloudTaskResourceName,
  buildMinimalDemoRefundTaskPayload,
  EnqueueDemoRefundTaskInput,
  EnqueueDemoRefundTaskResult,
  sanitizeQueueError,
} from './background-queue.types';

interface ServiceAccountKeyFile {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface CachedAccessToken {
  token: string;
  expiresAtMs: number;
}

const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const DEFAULT_METADATA_TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';
const DEFAULT_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Dispatches delayed tasks to Google Cloud Tasks v2 REST API using Workload Identity / GCE
 * metadata server tokens (or GOOGLE_APPLICATION_CREDENTIALS service account key in staging/local).
 */
@Injectable()
export class GcpCloudTasksProvider implements BackgroundQueueProvider {
  readonly mode = 'gcp_cloud_tasks' as const;
  private readonly logger = new Logger(GcpCloudTasksProvider.name);
  private cachedToken: CachedAccessToken | null = null;
  private cachedKeyFile: ServiceAccountKeyFile | null = null;

  constructor(private readonly configService: ConfigService<ValidatedEnv, true>) {}

  async enqueueDemoRefundTask(
    input: EnqueueDemoRefundTaskInput,
  ): Promise<EnqueueDemoRefundTaskResult> {
    const projectId = this.requireConfig('GOOGLE_CLOUD_PROJECT_ID');
    const location = this.requireConfig('GOOGLE_CLOUD_LOCATION');
    const queueName = this.requireConfig('GOOGLE_CLOUD_TASKS_QUEUE');
    const workerBaseUrl = this.requireConfig('WORKER_BASE_URL').replace(/\/+$/, '');
    const audience = this.requireConfig('WORKER_OIDC_AUDIENCE');
    const serviceAccountEmail = this.requireConfig('GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT');

    const taskName = buildCloudTaskResourceName({
      projectId,
      location,
      queueName,
      outboxEventId: input.outboxEventId,
    });

    const parsedScheduleMs = Date.parse(input.processAfter);
    const scheduleIso = Number.isFinite(parsedScheduleMs)
      ? new Date(Math.max(parsedScheduleMs, Date.now())).toISOString()
      : new Date().toISOString();

    const minimalPayload = buildMinimalDemoRefundTaskPayload(input.outboxEventId);
    const bodyBase64 = Buffer.from(JSON.stringify(minimalPayload), 'utf8').toString('base64');

    const taskRequestPayload = {
      task: {
        name: taskName,
        ...(Number.isFinite(parsedScheduleMs) && parsedScheduleMs > Date.now()
          ? { scheduleTime: scheduleIso }
          : {}),
        httpRequest: {
          httpMethod: 'POST',
          url: `${workerBaseUrl}/api/v1/internal/worker/refunds/process`,
          headers: {
            'Content-Type': 'application/json',
          },
          body: bodyBase64,
          oidcToken: {
            serviceAccountEmail,
            audience,
          },
        },
      },
    };

    const accessToken = await this.getAccessToken();
    const createTaskUrl = `https://cloudtasks.googleapis.com/v2/projects/${encodeURIComponent(
      projectId,
    )}/locations/${encodeURIComponent(location)}/queues/${encodeURIComponent(queueName)}/tasks`;

    const response = await fetch(createTaskUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(taskRequestPayload),
      signal: AbortSignal.timeout(10_000),
    });

    if (response.status === 409) {
      return {
        taskName,
        provider: this.mode,
        scheduleTime: scheduleIso,
        deduplicated: true,
      };
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(
        sanitizeQueueError(`Cloud Tasks HTTP ${response.status}: ${text || response.statusText}`),
      );
    }

    return {
      taskName,
      provider: this.mode,
      scheduleTime: scheduleIso,
      deduplicated: false,
    };
  }

  private requireConfig(key: keyof ValidatedEnv): string {
    const value = this.configService.get(key, { infer: true });
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`Missing required GCP Cloud Tasks configuration: ${String(key)}`);
    }
    return value.trim();
  }

  private async getAccessToken(): Promise<string> {
    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });
    const staticOverride = this.configService.get('GOOGLE_CLOUD_ACCESS_TOKEN', { infer: true });
    if (nodeEnv !== 'production' && staticOverride) {
      return staticOverride;
    }

    const nowMs = Date.now();
    if (this.cachedToken && this.cachedToken.expiresAtMs - 60_000 > nowMs) {
      return this.cachedToken.token;
    }

    const keyFilePath = process.env['GOOGLE_APPLICATION_CREDENTIALS']?.trim();
    if (keyFilePath) {
      return this.fetchServiceAccountKeyToken(keyFilePath);
    }

    return this.fetchMetadataServerToken();
  }

  private async fetchMetadataServerToken(): Promise<string> {
    const response = await fetch(DEFAULT_METADATA_TOKEN_URL, {
      headers: {
        'Metadata-Flavor': 'Google',
      },
      signal: AbortSignal.timeout(5_000),
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch GCP metadata server access token (HTTP ${response.status})`);
    }

    const json = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) {
      throw new Error('GCP metadata server response did not contain access_token');
    }

    const ttlMs = typeof json.expires_in === 'number' ? json.expires_in * 1000 : 300_000;
    this.cachedToken = {
      token: json.access_token,
      expiresAtMs: Date.now() + ttlMs,
    };
    return this.cachedToken.token;
  }

  private async fetchServiceAccountKeyToken(keyFilePath: string): Promise<string> {
    if (!this.cachedKeyFile) {
      const parsed = JSON.parse(
        readFileSync(keyFilePath, 'utf8'),
      ) as Partial<ServiceAccountKeyFile>;
      if (!parsed.client_email || !parsed.private_key) {
        throw new Error(
          'GOOGLE_APPLICATION_CREDENTIALS key file is missing client_email or private_key',
        );
      }
      this.cachedKeyFile = {
        client_email: parsed.client_email,
        private_key: parsed.private_key,
        token_uri: parsed.token_uri || DEFAULT_OAUTH_TOKEN_URL,
      };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const tokenUri = this.cachedKeyFile.token_uri || DEFAULT_OAUTH_TOKEN_URL;
    const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claimSet = toBase64Url(
      JSON.stringify({
        iss: this.cachedKeyFile.client_email,
        scope: CLOUD_PLATFORM_SCOPE,
        aud: tokenUri,
        iat: nowSec,
        exp: nowSec + 3600,
      }),
    );

    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${claimSet}`);
    signer.end();
    const signature = toBase64Url(signer.sign(this.cachedKeyFile.private_key));
    const assertion = `${header}.${claimSet}.${signature}`;

    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    });

    const response = await fetch(tokenUri, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      this.logger.warn(`Service account OAuth token exchange failed: HTTP ${response.status}`);
      throw new Error(sanitizeQueueError(`Service account OAuth exchange failed: ${errorText}`));
    }

    const json = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) {
      throw new Error('OAuth token response missing access_token');
    }

    const ttlMs = typeof json.expires_in === 'number' ? json.expires_in * 1000 : 300_000;
    this.cachedToken = {
      token: json.access_token,
      expiresAtMs: Date.now() + ttlMs,
    };
    return this.cachedToken.token;
  }
}
