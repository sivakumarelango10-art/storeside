import { apiClient } from "@/lib/api-client";
import type {
  AdminPaymentObservabilitySnapshot,
  AdminPaymentReconciliationSummary,
  AdminWebhookIssueSummary,
  AdminWebhookReplayResult,
  CreateMerchantRefundInput,
  CreateMerchantRefundResult,
  InitiatePaymentInput,
  InitiatePaymentResult,
  PaymentRecordWithLedger,
  WebhookIssueStatusFilter,
} from "@/types/api";

// ============================================================================
// Customer Payments API (`PaymentsController`: `/api/v1/payments/*`)
// ============================================================================

export function initiateCustomerPayment(
  accessToken: string,
  input: InitiatePaymentInput
): Promise<InitiatePaymentResult> {
  return apiClient.post<InitiatePaymentResult>("/payments/initiate", input, {
    accessToken,
  });
}

export function getCustomerPaymentLedger(
  accessToken: string,
  paymentId: string,
  signal?: AbortSignal
): Promise<PaymentRecordWithLedger> {
  return apiClient.get<PaymentRecordWithLedger>(
    `/payments/${encodeURIComponent(paymentId)}`,
    {
      accessToken,
      signal,
    }
  );
}

export function cancelCustomerPayment(
  accessToken: string,
  paymentId: string,
  reason?: string
): Promise<PaymentRecordWithLedger> {
  return apiClient.post<PaymentRecordWithLedger>(
    `/payments/${encodeURIComponent(paymentId)}/cancel`,
    reason?.trim() ? { reason: reason.trim() } : {},
    { accessToken }
  );
}

// ============================================================================
// Merchant Store Payments & Refunds API (`MerchantRefundsController`)
// ============================================================================

export function createMerchantOrderRefund(
  accessToken: string,
  storeId: string,
  orderId: string,
  input: CreateMerchantRefundInput
): Promise<CreateMerchantRefundResult> {
  return apiClient.post<CreateMerchantRefundResult>(
    `/stores/${encodeURIComponent(storeId)}/orders/${encodeURIComponent(orderId)}/refunds`,
    input,
    { accessToken }
  );
}

export function getMerchantPaymentLedger(
  accessToken: string,
  storeId: string,
  paymentId: string,
  signal?: AbortSignal
): Promise<PaymentRecordWithLedger> {
  return apiClient.get<PaymentRecordWithLedger>(
    `/stores/${encodeURIComponent(storeId)}/payments/${encodeURIComponent(paymentId)}`,
    {
      accessToken,
      signal,
    }
  );
}

// ============================================================================
// Platform Admin Payments, Outbox & Webhook Recovery (`AdminPaymentsController`)
// ============================================================================

export function getAdminPaymentObservability(
  accessToken: string,
  signal?: AbortSignal
): Promise<AdminPaymentObservabilitySnapshot> {
  return apiClient.get<AdminPaymentObservabilitySnapshot>(
    "/admin/payments/observability",
    {
      accessToken,
      signal,
    }
  );
}

export function runAdminPaymentReconciliation(
  accessToken: string
): Promise<AdminPaymentReconciliationSummary> {
  return apiClient.post<AdminPaymentReconciliationSummary>(
    "/admin/payments/reconcile",
    {},
    { accessToken }
  );
}

export function requeueAdminOutboxEvent(
  accessToken: string,
  outboxEventId: string
): Promise<{ requeued: boolean; id: string }> {
  return apiClient.post<{ requeued: boolean; id: string }>(
    `/admin/payments/outbox/${encodeURIComponent(outboxEventId)}/requeue`,
    {},
    { accessToken }
  );
}

export function listAdminWebhookIssues(
  accessToken: string,
  params: { status?: WebhookIssueStatusFilter; limit?: number } = {},
  signal?: AbortSignal
): Promise<{ issues: AdminWebhookIssueSummary[] }> {
  return apiClient.get<{ issues: AdminWebhookIssueSummary[] }>(
    "/admin/payments/webhooks/issues",
    {
      accessToken,
      query: {
        status: params.status,
        limit: params.limit,
      },
      signal,
    }
  );
}

export function listAdminDeadLetterWebhooks(
  accessToken: string,
  limit?: number,
  signal?: AbortSignal
): Promise<{ items: AdminWebhookIssueSummary[] }> {
  return apiClient.get<{ items: AdminWebhookIssueSummary[] }>(
    "/admin/payments/webhooks/dead-letters",
    {
      accessToken,
      query: { limit },
      signal,
    }
  );
}

export function replayAdminWebhookEvent(
  accessToken: string,
  webhookEventId: string
): Promise<AdminWebhookReplayResult> {
  return apiClient.post<AdminWebhookReplayResult>(
    `/admin/payments/webhooks/${encodeURIComponent(webhookEventId)}/replay`,
    {},
    { accessToken }
  );
}
