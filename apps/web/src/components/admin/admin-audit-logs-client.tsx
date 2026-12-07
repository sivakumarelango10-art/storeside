"use client";

import * as React from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  Lock,
  Search,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import {
  AdminShell,
  formatAdminDateTime,
} from "@/components/admin/admin-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getAdminApiErrorMessage as getApiErrorMessage } from "@/lib/api-client";
import { listAdminAuditLogs } from "@/lib/api/admin";
import type { AdminAuditLogItem, PaginationMeta } from "@/types/api";

export function AdminAuditLogsClient() {
  const { isAuthenticated, profile, getAccessToken } = useAuth();
  const [logs, setLogs] = React.useState<AdminAuditLogItem[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 0,
  });

  const [searchInput, setSearchInput] = React.useState("");
  const [actionFilter, setActionFilter] = React.useState("");
  const [resourceFilter, setResourceFilter] = React.useState("");
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState("");
  const [appliedFilters, setAppliedFilters] = React.useState({
    search: "",
    action: "",
    resourceType: "",
    from: "",
    to: "",
  });

  const [page, setPage] = React.useState(1);
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isAuthenticated || profile?.platformRole !== "super_admin") {
      return;
    }
    let active = true;
    const controller = new AbortController();

    void Promise.resolve().then(async () => {
      if (!active) return;
      const token = await getAccessToken();
      if (!active || !token) return;
      setLoading(true);
      setErrorMessage(null);
      try {
        const res = await listAdminAuditLogs(
          token,
          {
            page,
            limit: 25,
            ...(appliedFilters.search ? { search: appliedFilters.search } : {}),
            ...(appliedFilters.action ? { action: appliedFilters.action } : {}),
            ...(appliedFilters.resourceType
              ? { resourceType: appliedFilters.resourceType }
              : {}),
            ...(appliedFilters.from
              ? { from: new Date(`${appliedFilters.from}T00:00:00.000Z`).toISOString() }
              : {}),
            ...(appliedFilters.to
              ? { to: new Date(`${appliedFilters.to}T23:59:59.999Z`).toISOString() }
              : {}),
          },
          controller.signal
        );
        if (!active) return;
        setLogs(res.items);
        setMeta(res.meta);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getApiErrorMessage(error));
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
  }, [isAuthenticated, profile?.platformRole, getAccessToken, page, appliedFilters]);

  const handleApplyFilters = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setAppliedFilters({
      search: searchInput.trim(),
      action: actionFilter.trim(),
      resourceType: resourceFilter.trim(),
      from: fromDate,
      to: toDate,
    });
  };

  return (
    <AdminShell
      title="Immutable Audit Logs"
      description="Inspect platform-wide and store-level security events. Audit records are append-only, redacted, and read-only."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Platform Admin", href: "/admin" },
        { label: "Audit Logs" },
      ]}
      headerActions={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-linen bg-white px-3 py-1.5 text-xs font-medium text-ink-secondary">
          <Lock className="h-3.5 w-3.5 text-pine" aria-hidden="true" />
          Read-only Explorer
        </span>
      }
    >
      <div className="space-y-5">
        <form
          onSubmit={handleApplyFilters}
          className="grid gap-3 rounded-3xl border border-linen bg-white p-4 sm:grid-cols-2 xl:grid-cols-6"
        >
          <div className="relative xl:col-span-2">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search actor email, store, action..."
              className="h-9 pl-8 text-xs"
            />
          </div>
          <Input
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            placeholder="Action e.g. admin.store"
            className="h-9 font-mono text-xs"
          />
          <Input
            value={resourceFilter}
            onChange={(e) => setResourceFilter(e.target.value)}
            placeholder="Resource e.g. store"
            className="h-9 font-mono text-xs"
          />
          <Input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 text-xs"
          />
          <div className="flex items-center gap-2">
            <Input
              type="date"
              aria-label="To date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-9 text-xs"
            />
            <Button type="submit" size="sm" variant="primary">
              Filter
            </Button>
          </div>
        </form>

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="h-20 animate-pulse rounded-3xl border border-linen bg-white"
              />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-linen bg-white p-10 text-center">
            <FileSearch
              className="mx-auto h-8 w-8 text-ink-muted"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-semibold text-ink">
              No audit events found
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              Try widening your search criteria or date window.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {logs.map((entry) => {
              const isExpanded = expandedId === entry.id;
              return (
                <article
                  key={entry.id}
                  className="rounded-3xl border border-linen bg-white p-5 text-xs"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-pine">
                        {entry.action}
                      </span>
                      <Badge variant="neutral">{entry.resourceType}</Badge>
                      {entry.storeName ? (
                        <Badge variant="eco">{entry.storeName}</Badge>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 text-ink-muted">
                      <span>{formatAdminDateTime(entry.createdAt)}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setExpandedId(isExpanded ? null : entry.id)
                        }
                      >
                        {isExpanded ? "Hide diff" : "Inspect"}
                      </Button>
                    </div>
                  </div>

                  <p className="mt-1.5 text-ink-secondary">
                    Actor: {entry.actorEmail ?? "System"}{" "}
                    {entry.resourceId ? `· Resource ID: ${entry.resourceId}` : ""}
                    {entry.ipAddress ? ` · IP: ${entry.ipAddress}` : ""}
                  </p>

                  {isExpanded ? (
                    <div className="mt-4 grid gap-3 border-t border-linen pt-4 md:grid-cols-2">
                      <div>
                        <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-ink-muted uppercase">
                          Before State
                        </p>
                        <pre className="max-h-60 overflow-auto rounded-2xl bg-surface p-3 font-mono text-[11px] text-ink-secondary">
                          {entry.beforeData
                            ? JSON.stringify(entry.beforeData, null, 2)
                            : "null"}
                        </pre>
                      </div>
                      <div>
                        <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-ink-muted uppercase">
                          After State
                        </p>
                        <pre className="max-h-60 overflow-auto rounded-2xl bg-surface p-3 font-mono text-[11px] text-ink-secondary">
                          {entry.afterData
                            ? JSON.stringify(entry.afterData, null, 2)
                            : "null"}
                        </pre>
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}

        {meta.totalPages > 1 ? (
          <div className="flex items-center justify-between rounded-2xl border border-linen bg-white px-4 py-3 text-xs text-ink-secondary">
            <span>
              Page {meta.page} of {meta.totalPages} ({meta.total} audit logs)
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={meta.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Prev
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={meta.page >= meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </AdminShell>
  );
}
