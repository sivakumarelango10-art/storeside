import { Injectable, Logger } from '@nestjs/common';

export type PaymentMetricKey =
  | 'paymentsInitiated'
  | 'paymentsCaptured'
  | 'paymentsFailed'
  | 'paymentsCancelled'
  | 'outboxEnqueued'
  | 'outboxClaimed'
  | 'outboxCompleted'
  | 'outboxRetried'
  | 'outboxDeadLettered'
  | 'outboxFencingConflicts'
  | 'webhooksAccepted'
  | 'webhooksDuplicated'
  | 'webhooksRejectedSignature'
  | 'webhooksRejectedConsistency'
  | 'webhooksUnmatchedQueued'
  | 'webhooksRecovered'
  | 'webhooksRecoveryRetried'
  | 'webhooksDeadLettered'
  | 'webhooksManualReplayed'
  | 'webhooksRejectedDuplicate'
  | 'refundsCreated'
  | 'refundsSucceeded'
  | 'refundsRetried'
  | 'refundsFailed'
  | 'reconciliationRuns'
  | 'paymentsReconciled'
  | 'paymentsReconciliationFailed'
  | 'paymentsReconciliationUnsupported'
  | 'refundsReconciled'
  | 'refundsReconciliationFailed'
  | 'refundsReconciliationUnsupported'
  | 'reconciliationProviderErrors'
  | 'reconciliationStaleLeases';

const SENSITIVE_KEY_PATTERN =
  /secret|signature|token|password|credential|private_?key|api_?key|authorization|cookie|pan|cvv/i;

function sanitizeStringValue(value: string): string {
  return value
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(
      /"?(?:secret|signature|token|password|apiKey|private_key)"?\s*[:=]\s*"?[^\s",}]+"?/gi,
      '[REDACTED]',
    )
    .slice(0, 400);
}

/**
 * Recursively strips secret-bearing fields and signatures from structured logs and errors.
 */
export function sanitizeTelemetryData(value: unknown, depth = 0): unknown {
  if (depth > 4) {
    return '[TRUNCATED]';
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return sanitizeStringValue(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeTelemetryData(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeTelemetryData(entry, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Captures in-process Stage 2 payment/outbox/webhook/refund runtime counters and emits
 * redacted structured operational logs.
 */
@Injectable()
export class PaymentObservabilityService {
  private readonly logger = new Logger('PaymentRuntimeTelemetry');
  private readonly counters: Record<PaymentMetricKey, number> = {
    paymentsInitiated: 0,
    paymentsCaptured: 0,
    paymentsFailed: 0,
    paymentsCancelled: 0,
    outboxEnqueued: 0,
    outboxClaimed: 0,
    outboxCompleted: 0,
    outboxRetried: 0,
    outboxDeadLettered: 0,
    outboxFencingConflicts: 0,
    webhooksAccepted: 0,
    webhooksDuplicated: 0,
    webhooksRejectedSignature: 0,
    webhooksRejectedConsistency: 0,
    webhooksUnmatchedQueued: 0,
    webhooksRecovered: 0,
    webhooksRecoveryRetried: 0,
    webhooksDeadLettered: 0,
    webhooksManualReplayed: 0,
    webhooksRejectedDuplicate: 0,
    refundsCreated: 0,
    refundsSucceeded: 0,
    refundsRetried: 0,
    refundsFailed: 0,
    reconciliationRuns: 0,
    paymentsReconciled: 0,
    paymentsReconciliationFailed: 0,
    paymentsReconciliationUnsupported: 0,
    refundsReconciled: 0,
    refundsReconciliationFailed: 0,
    refundsReconciliationUnsupported: 0,
    reconciliationProviderErrors: 0,
    reconciliationStaleLeases: 0,
  };
  private lastSuccessfulReconciliationAt: string | null = null;
  private lastReconciliationDurationMs: number | null = null;

  increment(metric: PaymentMetricKey, by = 1): void {
    this.counters[metric] += by;
  }

  recordReconciliationRun(durationMs: number, at: Date, succeeded: boolean): void {
    this.lastReconciliationDurationMs = Math.max(0, Math.round(durationMs));
    if (succeeded) {
      this.lastSuccessfulReconciliationAt = at.toISOString();
    }
  }

  getReconciliationTelemetry(): {
    lastSuccessfulAt: string | null;
    lastDurationMs: number | null;
  } {
    return {
      lastSuccessfulAt: this.lastSuccessfulReconciliationAt,
      lastDurationMs: this.lastReconciliationDurationMs,
    };
  }

  getMetrics(): Record<PaymentMetricKey, number> {
    return { ...this.counters };
  }

  logEvent(
    level: 'log' | 'warn' | 'error',
    event: string,
    context: Record<string, unknown> = {},
  ): void {
    const line = JSON.stringify({
      event,
      timestamp: new Date().toISOString(),
      ...(sanitizeTelemetryData(context) as Record<string, unknown>),
    });
    if (level === 'error') {
      this.logger.error(line);
      return;
    }
    if (level === 'warn') {
      this.logger.warn(line);
      return;
    }
    this.logger.log(line);
  }
}
