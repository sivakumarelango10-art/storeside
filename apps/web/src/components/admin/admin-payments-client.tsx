"use client";

import * as React from "react";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Webhook,
} from "lucide-react";
import { AdminShell, formatAdminDateTime } from "@/components/admin/admin-shell";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getAdminApiErrorMessage } from "@/lib/api-client";
import {
  getAdminPaymentObservability,
  listAdminWebhookIssues,
  replayAdminWebhookEvent,
  requeueAdminOutboxEvent,
  runAdminPaymentReconciliation,
} from "@/lib/api/payments";
import type {
  AdminPaymentObservabilitySnapshot,
  AdminPaymentReconciliationSummary,
  AdminWebhookIssueSummary,
  WebhookIssueStatusFilter,
} from "@/types/api";

const ISSUE_FILTERS: Array<{ value: WebhookIssueStatusFilter; label: string }> = [
  { value: "all_issues", label: "All Issues" },
  { value: "unmatched_pending", label: "Unmatched Pending" },
  { value: "retry_scheduled", label: "Retry Scheduled" },
  { value: "dead_lettered", label: "Dead-Lettered" },
  { value: "rejected", label: "Rejected" },
];

export function AdminPaymentsClient() {
  const { getAccessToken } = useAuth();
  const [snapshot, setSnapshot] =
    React.useState<AdminPaymentObservabilitySnapshot | null>(null);
  const [issues, setIssues] = React.useState<AdminWebhookIssueSummary[]>([]);
  const [statusFilter, setStatusFilter] =
    React.useState<WebhookIssueStatusFilter>("all_issues");
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [reconciling, setReconciling] = React.useState(false);
  const [lastReconcileSummary, setLastReconcileSummary] =
    React.useState<AdminPaymentReconciliationSummary | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    const controller = new AbortController();

    void Promise.resolve().then(async () => {
      const token = await getAccessToken();
      if (!active || !token) return;
      setLoading(true);
      setErrorMessage(null);
      try {
        const [obs, issueRes] = await Promise.all([
          getAdminPaymentObservability(token, controller.signal),
          listAdminWebhookIssues(
            token,
            { status: statusFilter, limit: 25 },
            controller.signal
          ),
        ]);
        if (!active) return;
        setSnapshot(obs);
        setIssues(issueRes.issues);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getAdminApiErrorMessage(error));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [getAccessToken, statusFilter, reloadNonce]);

  const handleRunReconciliation = async () => {
    const token = await getAccessToken();
    if (!token) return;
    setReconciling(true);
    setErrorMessage(null);
    setNotice(null);
    try {
      const summary = await runAdminPaymentReconciliation(token);
      setLastReconcileSummary(summary);
      setNotice(
        summary.skipped
          ? `Reconciliation skipped (${summary.skipReason ?? "busy"}).`
          : `Reconciliation sweep finished in ${summary.durationMs}ms.`
      );
      setReloadNonce((n) => n + 1);
    } catch (error) {
      setErrorMessage(getAdminApiErrorMessage(error));
    } finally {
      setReconciling(false);
    }
  };

  const handleRequeueOutbox = async (outboxId: string) => {
    const token = await getAccessToken();
    if (!token) return;
    setBusyId(outboxId);
    setErrorMessage(null);
    setNotice(null);
    try {
      await requeueAdminOutboxEvent(token, outboxId);
      setNotice(`Outbox event ${outboxId} requeued for retry.`);
      setReloadNonce((n) => n + 1);
    } catch (error) {
      setErrorMessage(getAdminApiErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  const handleReplayWebhook = async (webhookId: string) => {
    const token = await getAccessToken();
    if (!token) return;
    setBusyId(webhookId);
    setErrorMessage(null);
    setNotice(null);
    try {
      const res = await replayAdminWebhookEvent(token, webhookId);
      setNotice(
        `Webhook ${webhookId} queued for recovery (${res.webhookStatus}).`
      );
      setReloadNonce((n) => n + 1);
    } catch (error) {
      setErrorMessage(getAdminApiErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminShell
      title="Payments, Outbox & Webhook Recovery"
      description="Inspect stuck pending payments/refunds, dead-lettered outbox jobs, and recoverable provider webhook events."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Admin", href: "/admin" },
        { label: "Payments & Outbox" },
      ]}
      headerActions={
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setReloadNonce((n) => n + 1)}
            disabled={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => void handleRunReconciliation()}
            disabled={reconciling}
          >
            {reconciling ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Run Reconciliation Sweep
          </Button>
        </div>
      }
    >
      {notice ? (
        <div
          role="status"
          className="mb-6 flex items-center gap-2 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {errorMessage}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : null}

      {loading && !snapshot ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((slot) => (
            <div
              key={slot}
              className="h-28 animate-pulse rounded-3xl border border-linen bg-white"
            />
          ))}
        </div>
      ) : snapshot ? (
        <div className="space-y-8">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-3xl border border-linen bg-white p-5 shadow-xs">
              <p className="text-xs font-semibold text-ink-muted uppercase">
                Stuck Pending
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-ink">
                {snapshot.stuckPendingPaymentsCount} pay ·{" "}
                {snapshot.stuckPendingRefundsCount} ref
              </p>
              <p className="mt-1 text-[11px] text-ink-muted">
                Last sweep: {formatAdminDateTime(snapshot.reconciliation.lastSuccessfulAt)}
              </p>
            </div>
            <div className="rounded-3xl border border-linen bg-white p-5 shadow-xs">
              <p className="text-xs font-semibold text-ink-muted uppercase">
                Outbox Queue
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-ink">
                {snapshot.outbox.pendingCount} pending
              </p>
              <p className="mt-1 text-[11px] text-ink-muted">
                {snapshot.outbox.processingCount} processing ·{" "}
                {snapshot.outbox.staleLeaseCount} stale leases
              </p>
            </div>
            <div className="rounded-3xl border border-linen bg-white p-5 shadow-xs">
              <p className="text-xs font-semibold text-ink-muted uppercase">
                Dead-Letter Outbox
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-ink">
                {snapshot.outbox.deadLetteredCount}
              </p>
              <p className="mt-1 text-[11px] text-ink-muted">
                Requeue below to schedule retry
              </p>
            </div>
            <div className="rounded-3xl border border-linen bg-white p-5 shadow-xs">
              <p className="text-xs font-semibold text-ink-muted uppercase">
                Webhook Recovery
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-ink">
                {snapshot.webhookRecovery.unmatchedPendingCount +
                  snapshot.webhookRecovery.retryScheduledCount}{" "}
                queued
              </p>
              <p className="mt-1 text-[11px] text-ink-muted">
                {snapshot.webhookRecovery.deadLetteredCount} dead ·{" "}
                {snapshot.webhookRecovery.rejectedCount} rejected
              </p>
            </div>
          </div>

          {lastReconcileSummary ? (
            <section className="rounded-3xl border border-[#cfe0d4] bg-surface-sage/35 p-5 text-xs">
              <h2 className="font-display text-base font-semibold text-ink">
                Latest Manual Reconciliation Result
              </h2>
              <p className="mt-1 font-mono text-ink-secondary">
                Payments scanned: {lastReconcileSummary.scannedStuckPayments} (
                {lastReconcileSummary.reconciledPaymentsCaptured} captured,{" "}
                {lastReconcileSummary.reconciledPaymentsFailed} failed) · Refunds
                scanned: {lastReconcileSummary.scannedStuckRefunds} (
                {lastReconcileSummary.reconciledRefundsSucceeded} succeeded) ·
                Webhooks recovered: {lastReconcileSummary.recoveredWebhooks}
              </p>
            </section>
          ) : null}

          <section className="rounded-3xl border border-linen bg-white p-6 shadow-xs">
            <h2 className="font-display text-xl font-semibold text-ink">
              Dead-Letter Outbox Events ({snapshot.recentDeadLetterEvents.length})
            </h2>
            {snapshot.recentDeadLetterEvents.length === 0 ? (
              <p className="mt-3 text-sm text-ink-muted">
                No dead-lettered outbox jobs pending.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-linen text-ink-muted uppercase">
                      <th className="py-2 pr-4">Event Type</th>
                      <th className="py-2 pr-4">Aggregate</th>
                      <th className="py-2 pr-4">Attempts</th>
                      <th className="py-2 pr-4">Last Error</th>
                      <th className="py-2 pr-4">Dead-Lettered</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-linen">
                    {snapshot.recentDeadLetterEvents.map((evt) => (
                      <tr key={evt.id}>
                        <td className="py-3 pr-4 font-mono font-semibold text-ink">
                          {evt.eventType}
                        </td>
                        <td className="py-3 pr-4 font-mono text-ink-secondary">
                          {evt.aggregateType}:{evt.aggregateId.slice(0, 8)}
                        </td>
                        <td className="py-3 pr-4 font-mono">{evt.attempts}</td>
                        <td className="py-3 pr-4 text-ink-secondary">
                          {evt.lastError ?? "—"}
                        </td>
                        <td className="py-3 pr-4 text-ink-muted">
                          {formatAdminDateTime(evt.deadLetteredAt)}
                        </td>
                        <td className="py-3 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === evt.id}
                            onClick={() => void handleRequeueOutbox(evt.id)}
                          >
                            {busyId === evt.id ? "Requeuing..." : "Requeue"}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-3xl border border-linen bg-white p-6 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linen pb-4">
              <div className="flex items-center gap-2">
                <Webhook className="h-5 w-5 text-pine" aria-hidden="true" />
                <h2 className="font-display text-xl font-semibold text-ink">
                  Webhook Issues &amp; Dead Letters ({issues.length})
                </h2>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ISSUE_FILTERS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => setStatusFilter(f.value)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      statusFilter === f.value
                        ? "bg-pine text-white"
                        : "bg-surface text-ink-secondary hover:bg-surface-muted"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {issues.length === 0 ? (
              <p className="mt-4 text-sm text-ink-muted">
                No webhook issues match the selected filter.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-linen text-ink-muted uppercase">
                      <th className="py-2 pr-4">Provider / Type</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Attempts</th>
                      <th className="py-2 pr-4">Reason / Error</th>
                      <th className="py-2 pr-4">Next Retry</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-linen">
                    {issues.map((issue) => (
                      <tr key={issue.id}>
                        <td className="py-3 pr-4">
                          <span className="font-semibold uppercase text-ink">
                            {issue.provider}
                          </span>{" "}
                          <span className="font-mono text-ink-secondary">
                            {issue.eventType}
                          </span>
                        </td>
                        <td className="py-3 pr-4">
                          <Badge
                            variant={
                              issue.status === "dead_lettered" ||
                              issue.status === "rejected"
                                ? "warm"
                                : "neutral"
                            }
                          >
                            {issue.status}
                          </Badge>
                        </td>
                        <td className="py-3 pr-4 font-mono">{issue.attempts}</td>
                        <td className="py-3 pr-4 text-ink-secondary">
                          {issue.lastError ?? issue.failureReason ?? "—"}
                        </td>
                        <td className="py-3 pr-4 text-ink-muted">
                          {formatAdminDateTime(issue.nextAttemptAt)}
                        </td>
                        <td className="py-3 text-right">
                          {issue.status === "dead_lettered" ||
                          issue.status === "unmatched_pending" ||
                          issue.status === "retry_scheduled" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === issue.id}
                              onClick={() => void handleReplayWebhook(issue.id)}
                            >
                              {busyId === issue.id ? "Replaying..." : "Replay"}
                            </Button>
                          ) : (
                            <span className="text-ink-muted">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}
    </AdminShell>
  );
}
