import { InjectionToken } from '@nestjs/common';
import { BackgroundQueueProviderMode } from '../../config/env.validation';
import {
  DEMO_REFUND_OUTBOX_EVENT,
  DemoRefundDispatchMetadata,
  DemoRefundOutboxPayload,
} from '../payments/refund-processor.service';

export const BACKGROUND_QUEUE_PROVIDER_TOKEN: InjectionToken<BackgroundQueueProvider> = Symbol(
  'BACKGROUND_QUEUE_PROVIDER_TOKEN',
);

export interface EnqueueDemoRefundTaskInput {
  outboxEventId: string;
  processAfter: string;
}

export interface EnqueueDemoRefundTaskResult {
  taskName: string;
  provider: BackgroundQueueProviderMode;
  scheduleTime: string;
  deduplicated: boolean;
}

export interface DemoRefundCloudTaskPayload {
  outboxEventId: string;
  eventType: typeof DEMO_REFUND_OUTBOX_EVENT;
}

export interface BackgroundQueueProvider {
  readonly mode: BackgroundQueueProviderMode;
  enqueueDemoRefundTask(input: EnqueueDemoRefundTaskInput): Promise<EnqueueDemoRefundTaskResult>;
}

const SAFE_TASK_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

/**
 * Derives a deterministic Cloud Tasks task ID strictly from the immutable outbox event ID
 * so duplicate submissions within Cloud Tasks' deduplication window coalesce to one task.
 */
export function buildDeterministicRefundTaskId(outboxEventId: string): string {
  const trimmed = outboxEventId.trim();
  if (!SAFE_TASK_ID_PATTERN.test(trimmed)) {
    throw new Error(`Invalid outboxEventId for deterministic task ID: "${trimmed}"`);
  }
  return `demo-refund-${trimmed}`;
}

export function buildCloudTaskResourceName(params: {
  projectId: string;
  location: string;
  queueName: string;
  outboxEventId: string;
}): string {
  const taskId = buildDeterministicRefundTaskId(params.outboxEventId);
  return `projects/${params.projectId}/locations/${params.location}/queues/${params.queueName}/tasks/${taskId}`;
}

export function buildMinimalDemoRefundTaskPayload(
  outboxEventId: string,
): DemoRefundCloudTaskPayload {
  return {
    outboxEventId,
    eventType: DEMO_REFUND_OUTBOX_EVENT,
  };
}

export function sanitizeQueueError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? 'Unknown queue error');
  return raw
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/"?(?:access_token|private_key|secret|token)"?\s*:\s*"[^"]+"/gi, '[REDACTED]')
    .slice(0, 300);
}

export function mergeOutboxDispatchPayload(
  existing: DemoRefundOutboxPayload,
  dispatch: DemoRefundDispatchMetadata,
): DemoRefundOutboxPayload {
  return {
    ...existing,
    dispatch,
  };
}
