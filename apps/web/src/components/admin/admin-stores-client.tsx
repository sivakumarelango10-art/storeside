"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Search,
  Store,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { AdminConfirmModal } from "@/components/admin/admin-confirm-modal";
import {
  AdminShell,
  formatAdminDate,
  StoreStatusBadge,
} from "@/components/admin/admin-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getAdminApiErrorMessage as getApiErrorMessage } from "@/lib/api-client";
import {
  listAdminStores,
  reactivateAdminStore,
  suspendAdminStore,
} from "@/lib/api/admin";
import type {
  AdminStoreSummary,
  PaginationMeta,
  StoreStatus,
} from "@/types/api";

const STATUS_TABS: Array<{ value: StoreStatus | "all"; label: string }> = [
  { value: "all", label: "All Stores" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
  { value: "archived", label: "Archived" },
];

export function AdminStoresClient() {
  const { isAuthenticated, profile, getAccessToken } = useAuth();
  const [stores, setStores] = React.useState<AdminStoreSummary[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [statusFilter, setStatusFilter] = React.useState<StoreStatus | "all">(
    "all"
  );
  const [searchInput, setSearchInput] = React.useState("");
  const [appliedSearch, setAppliedSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [pendingAction, setPendingAction] = React.useState<{
    store: AdminStoreSummary;
    type: "suspend" | "reactivate";
  } | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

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
        const res = await listAdminStores(
          token,
          {
            page,
            limit: 20,
            ...(statusFilter !== "all" ? { status: statusFilter } : {}),
            ...(appliedSearch ? { search: appliedSearch } : {}),
          },
          controller.signal
        );
        if (!active) return;
        setStores(res.items);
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
  }, [
    isAuthenticated,
    profile?.platformRole,
    getAccessToken,
    page,
    statusFilter,
    appliedSearch,
    reloadNonce,
  ]);

  const handleConfirmModeration = async (reason: string) => {
    if (!pendingAction) return;
    const token = await getAccessToken();
    if (!token) {
      setErrorMessage("Session expired. Please sign in again.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setNoticeMessage(null);
    try {
      if (pendingAction.type === "suspend") {
        await suspendAdminStore(token, pendingAction.store.id, reason);
        setNoticeMessage(
          `Suspended store "${pendingAction.store.name}" and logged the change.`
        );
      } else {
        await reactivateAdminStore(token, pendingAction.store.id, reason);
        setNoticeMessage(
          `Reactivated store "${pendingAction.store.name}" and logged the change.`
        );
      }
      setPendingAction(null);
      setReloadNonce((n) => n + 1);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminShell
      title="Merchant Stores"
      description="Inspect multi-tenant stores, owners, plan subscriptions, and enforce store suspension or reactivation."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Platform Admin", href: "/admin" },
        { label: "Stores" },
      ]}
    >
      <div className="space-y-5">
        {/* Filters */}
        <div className="flex flex-col gap-3 rounded-3xl border border-linen bg-white p-4 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.value);
                  setPage(1);
                }}
                className={
                  statusFilter === tab.value
                    ? "rounded-full bg-pine px-3.5 py-1.5 text-xs font-semibold text-white"
                    : "rounded-full border border-linen bg-surface px-3.5 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink"
                }
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              setAppliedSearch(searchInput.trim());
              setPage(1);
            }}
            className="flex w-full items-center gap-2 md:w-80"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <Input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search name, slug, or owner..."
                className="h-9 pl-8 text-xs"
              />
            </div>
            <Button type="submit" size="sm" variant="outline">
              Search
            </Button>
          </form>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {noticeMessage ? (
          <div
            role="status"
            className="rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
          >
            {noticeMessage}
          </div>
        ) : null}

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-24 animate-pulse rounded-3xl border border-linen bg-white"
              />
            ))}
          </div>
        ) : stores.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-linen bg-white p-10 text-center">
            <Store className="mx-auto h-8 w-8 text-ink-muted" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-ink">No matching stores</p>
            <p className="mt-1 text-xs text-ink-muted">
              No stores matched your current filter or search query.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {stores.map((store) => (
              <article
                key={store.id}
                className="flex flex-col gap-4 rounded-3xl border border-linen bg-white p-5 md:flex-row md:items-center md:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/admin/stores/${store.id}`}
                      className="font-display text-lg font-semibold text-ink hover:text-pine hover:underline"
                    >
                      {store.name}
                    </Link>
                    <StoreStatusBadge status={store.status} />
                    <Badge variant="neutral">
                      {store.currentSubscription?.planName ?? "No plan"}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-secondary">
                    <span className="font-mono">/{store.slug}</span> · Owner:{" "}
                    {store.owner.fullName
                      ? `${store.owner.fullName} (${store.owner.email})`
                      : store.owner.email}
                  </p>
                  <p className="text-[11px] text-ink-muted">
                    {store.productCount} products · {store.orderCount} orders ·{" "}
                    {store.memberCount} team members · Created{" "}
                    {formatAdminDate(store.createdAt)}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Link
                    href={`/admin/stores/${store.id}`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-linen bg-white px-4 text-xs font-semibold text-ink transition-colors hover:bg-surface"
                  >
                    Inspect <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                  {store.status === "active" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setPendingAction({ store, type: "suspend" })
                      }
                    >
                      Suspend
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      onClick={() =>
                        setPendingAction({ store, type: "reactivate" })
                      }
                    >
                      Reactivate
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Pagination */}
        {meta.totalPages > 1 ? (
          <div className="flex items-center justify-between rounded-2xl border border-linen bg-white px-4 py-3 text-xs text-ink-secondary">
            <span>
              Page {meta.page} of {meta.totalPages} ({meta.total} total stores)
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

      <AdminConfirmModal
        open={pendingAction !== null}
        title={
          pendingAction?.type === "suspend"
            ? `Suspend "${pendingAction.store.name}"?`
            : `Reactivate "${pendingAction?.store.name ?? ""}"?`
        }
        description={
          pendingAction?.type === "suspend"
            ? "Suspending disables public storefront checkout/cart mutations and blocks merchant mutations while preserving all existing products, orders, and inventory."
            : "Reactivating restores public storefront visibility and merchant catalog/order operations for this store."
        }
        confirmLabel={
          pendingAction?.type === "suspend" ? "Suspend Store" : "Reactivate Store"
        }
        tone={pendingAction?.type === "suspend" ? "warning" : "primary"}
        isSubmitting={submitting}
        onConfirm={handleConfirmModeration}
        onClose={() => setPendingAction(null)}
      />
    </AdminShell>
  );
}
