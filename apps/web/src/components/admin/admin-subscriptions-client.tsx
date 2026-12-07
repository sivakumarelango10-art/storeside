"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Plus,
  Search,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import {
  AdminShell,
  formatAdminDate,
  StoreStatusBadge,
  SubscriptionStatusBadge,
} from "@/components/admin/admin-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getAdminApiErrorMessage as getApiErrorMessage } from "@/lib/api-client";
import {
  createAdminSubscription,
  listAdminPlans,
  listAdminStores,
  listAdminSubscriptions,
  updateAdminSubscription,
} from "@/lib/api/admin";
import { formatCurrency } from "@/lib/format";
import type {
  AdminPlan,
  AdminStoreSummary,
  AdminSubscription,
  PaginationMeta,
  SubscriptionStatus,
} from "@/types/api";

const SUB_STATUSES: Array<{ value: SubscriptionStatus | "all"; label: string }> = [
  { value: "all", label: "All Statuses" },
  { value: "active", label: "Active" },
  { value: "pending", label: "Pending" },
  { value: "past_due", label: "Past due" },
  { value: "cancelled", label: "Cancelled" },
  { value: "expired", label: "Expired" },
];

function toDateInputValue(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

export function AdminSubscriptionsClient() {
  const { isAuthenticated, profile, getAccessToken } = useAuth();
  const [subscriptions, setSubscriptions] = React.useState<AdminSubscription[]>(
    []
  );
  const [plans, setPlans] = React.useState<AdminPlan[]>([]);
  const [stores, setStores] = React.useState<AdminStoreSummary[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });

  const [statusFilter, setStatusFilter] = React.useState<
    SubscriptionStatus | "all"
  >("all");
  const [planFilter, setPlanFilter] = React.useState<string>("all");
  const [searchInput, setSearchInput] = React.useState("");
  const [appliedSearch, setAppliedSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [editingSub, setEditingSub] = React.useState<AdminSubscription | null>(
    null
  );
  const [editPlanId, setEditPlanId] = React.useState("");
  const [editStatus, setEditStatus] =
    React.useState<SubscriptionStatus>("active");
  const [editPeriodEnd, setEditPeriodEnd] = React.useState("");
  const [editCancelAtEnd, setEditCancelAtEnd] = React.useState(false);
  const [editReason, setEditReason] = React.useState("");

  const [createOpen, setCreateOpen] = React.useState(false);
  const [newStoreId, setNewStoreId] = React.useState("");
  const [newPlanId, setNewPlanId] = React.useState("");
  const [newStatus, setNewStatus] =
    React.useState<SubscriptionStatus>("active");
  const [newPeriodEnd, setNewPeriodEnd] = React.useState("");
  const [newReason, setNewReason] = React.useState("");
  const [saving, setSaving] = React.useState(false);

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
        const [subsRes, plansRes, storesRes] = await Promise.all([
          listAdminSubscriptions(
            token,
            {
              page,
              limit: 20,
              ...(statusFilter !== "all" ? { status: statusFilter } : {}),
              ...(planFilter !== "all" ? { planId: planFilter } : {}),
              ...(appliedSearch ? { search: appliedSearch } : {}),
            },
            controller.signal
          ),
          listAdminPlans(token, controller.signal),
          listAdminStores(token, { page: 1, limit: 100 }, controller.signal),
        ]);
        if (!active) return;
        setSubscriptions(subsRes.items);
        setMeta(subsRes.meta);
        setPlans(plansRes);
        setStores(storesRes.items);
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
    planFilter,
    appliedSearch,
    reloadNonce,
  ]);

  const openEditor = (sub: AdminSubscription) => {
    setEditingSub(sub);
    setEditPlanId(sub.planId);
    setEditStatus(sub.status);
    setEditPeriodEnd(toDateInputValue(sub.currentPeriodEnd));
    setEditCancelAtEnd(sub.cancelAtPeriodEnd);
    setEditReason("");
    setErrorMessage(null);
    setNoticeMessage(null);
  };

  const handleSaveSubscription = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (!editingSub) return;
    const token = await getAccessToken();
    if (!token) {
      setErrorMessage("Session expired. Please sign in again.");
      return;
    }

    setSaving(true);
    setErrorMessage(null);
    setNoticeMessage(null);
    try {
      await updateAdminSubscription(token, editingSub.id, {
        planId: editPlanId,
        status: editStatus,
        currentPeriodEnd: editPeriodEnd
          ? new Date(`${editPeriodEnd}T23:59:59.000Z`).toISOString()
          : null,
        cancelAtPeriodEnd: editCancelAtEnd,
        ...(editReason.trim() ? { reason: editReason.trim() } : {}),
      });
      setEditingSub(null);
      setNoticeMessage(
        `Updated subscription for "${editingSub.storeName}" without modifying store records.`
      );
      setReloadNonce((n) => n + 1);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSubscription = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    const token = await getAccessToken();
    if (!token) {
      setErrorMessage("Session expired. Please sign in again.");
      return;
    }

    setSaving(true);
    setErrorMessage(null);
    setNoticeMessage(null);
    try {
      await createAdminSubscription(token, {
        storeId: newStoreId,
        planId: newPlanId,
        status: newStatus,
        ...(newPeriodEnd
          ? {
              currentPeriodEnd: new Date(
                `${newPeriodEnd}T23:59:59.000Z`
              ).toISOString(),
            }
          : {}),
        ...(newReason.trim() ? { reason: newReason.trim() } : {}),
      });
      setCreateOpen(false);
      setNewStoreId("");
      setNewPlanId("");
      setNewPeriodEnd("");
      setNewReason("");
      setNoticeMessage("Assigned subscription and recorded audit log entry.");
      setReloadNonce((n) => n + 1);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminShell
      title="Merchant Subscriptions"
      description="View store subscriptions, renewal dates, entitlements, and perform audited plan/status transitions without fabricating billing charges."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Platform Admin", href: "/admin" },
        { label: "Subscriptions" },
      ]}
      headerActions={
        <Button
          type="button"
          size="sm"
          disabled={stores.length === 0 || plans.length === 0}
          onClick={() => {
            setNewStoreId(stores[0]?.id ?? "");
            setNewPlanId(plans.find((p) => p.isActive)?.id ?? plans[0]?.id ?? "");
            setNewStatus("active");
            setNewPeriodEnd("");
            setNewReason("");
            setCreateOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Assign Subscription
        </Button>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-col gap-3 rounded-3xl border border-linen bg-white p-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {SUB_STATUSES.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.value);
                  setPage(1);
                }}
                className={
                  statusFilter === tab.value
                    ? "rounded-full bg-pine px-3 py-1.5 text-xs font-semibold text-white"
                    : "rounded-full border border-linen bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink"
                }
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <select
              aria-label="Filter by plan"
              value={planFilter}
              onChange={(e) => {
                setPlanFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-full border border-linen bg-white px-3 text-xs text-ink focus-visible:border-pine focus-visible:outline-none"
            >
              <option value="all">All Plans</option>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name} ({plan.code})
                </option>
              ))}
            </select>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                setAppliedSearch(searchInput.trim());
                setPage(1);
              }}
              className="flex items-center gap-2"
            >
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                  aria-hidden="true"
                />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search store or plan..."
                  className="h-9 w-52 pl-8 text-xs"
                />
              </div>
              <Button type="submit" size="sm" variant="outline">
                Search
              </Button>
            </form>
          </div>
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
            className="flex items-start gap-2 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{noticeMessage}</span>
          </div>
        ) : null}

        {createOpen ? (
          <form
            onSubmit={handleCreateSubscription}
            className="rounded-3xl border border-[#cfe0d4] bg-white p-6 shadow-xs"
          >
            <div className="flex items-center justify-between border-b border-linen pb-3">
              <h2 className="font-display text-lg font-semibold text-ink">
                Assign Store Subscription
              </h2>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setCreateOpen(false)}
              >
                Close
              </Button>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-ink uppercase">
                  Store
                </label>
                <select
                  required
                  value={newStoreId}
                  onChange={(e) => setNewStoreId(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-2xl border border-linen bg-white px-3 text-xs text-ink"
                >
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} (/{s.slug})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink uppercase">
                  Plan
                </label>
                <select
                  required
                  value={newPlanId}
                  onChange={(e) => setNewPlanId(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-2xl border border-linen bg-white px-3 text-xs text-ink"
                >
                  {plans
                    .filter((p) => p.isActive)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {formatCurrency(p.priceMonthly, p.currency)}/mo
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink uppercase">
                  Initial Status
                </label>
                <select
                  value={newStatus}
                  onChange={(e) =>
                    setNewStatus(e.target.value as SubscriptionStatus)
                  }
                  className="mt-1.5 h-10 w-full rounded-2xl border border-linen bg-white px-3 text-xs text-ink"
                >
                  <option value="active">Active</option>
                  <option value="pending">Pending</option>
                  <option value="past_due">Past due</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink uppercase">
                  Period End Date (optional)
                </label>
                <Input
                  type="date"
                  value={newPeriodEnd}
                  onChange={(e) => setNewPeriodEnd(e.target.value)}
                  className="mt-1.5 h-10 text-xs"
                />
              </div>
            </div>
            <div className="mt-4">
              <label className="block text-xs font-semibold text-ink uppercase">
                Audit Reason (optional)
              </label>
              <Input
                value={newReason}
                onChange={(e) => setNewReason(e.target.value)}
                placeholder="Reason for manual subscription assignment"
                className="mt-1.5 text-xs"
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Assigning..." : "Create Subscription"}
              </Button>
            </div>
          </form>
        ) : null}

        {editingSub ? (
          <form
            onSubmit={handleSaveSubscription}
            className="rounded-3xl border border-[#cfe0d4] bg-white p-6 shadow-xs"
          >
            <div className="flex items-center justify-between border-b border-linen pb-3">
              <h2 className="font-display text-lg font-semibold text-ink">
                Update Subscription — {editingSub.storeName}
              </h2>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setEditingSub(null)}
              >
                Close
              </Button>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-ink uppercase">
                  Plan
                </label>
                <select
                  value={editPlanId}
                  onChange={(e) => setEditPlanId(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-2xl border border-linen bg-white px-3 text-xs text-ink"
                >
                  {plans.map((p) => (
                    <option
                      key={p.id}
                      value={p.id}
                      disabled={!p.isActive && p.id !== editingSub.planId}
                    >
                      {p.name} ({p.code}){!p.isActive ? " [inactive]" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink uppercase">
                  Status
                </label>
                <select
                  value={editStatus}
                  onChange={(e) =>
                    setEditStatus(e.target.value as SubscriptionStatus)
                  }
                  className="mt-1.5 h-10 w-full rounded-2xl border border-linen bg-white px-3 text-xs text-ink"
                >
                  <option value="active">Active</option>
                  <option value="pending">Pending</option>
                  <option value="past_due">Past due</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="expired">Expired</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink uppercase">
                  Period End Date
                </label>
                <Input
                  type="date"
                  value={editPeriodEnd}
                  onChange={(e) => setEditPeriodEnd(e.target.value)}
                  className="mt-1.5 h-10 text-xs"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
                  <input
                    type="checkbox"
                    checked={editCancelAtEnd}
                    onChange={(e) => setEditCancelAtEnd(e.target.checked)}
                    className="h-4 w-4 accent-pine"
                  />
                  Cancel at period end
                </label>
              </div>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-semibold text-ink uppercase">
                Audit Reason (optional)
              </label>
              <Input
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="Document plan upgrade, downgrade, or status adjustment..."
                className="mt-1.5 text-xs"
              />
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setEditingSub(null)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Saving..." : "Save Subscription"}
              </Button>
            </div>
          </form>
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
        ) : subscriptions.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-linen bg-white p-10 text-center">
            <CreditCard
              className="mx-auto h-8 w-8 text-ink-muted"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-semibold text-ink">
              No subscriptions found
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              No store subscriptions match the current filters yet.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {subscriptions.map((sub) => (
              <article
                key={sub.id}
                className="flex flex-col gap-4 rounded-3xl border border-linen bg-white p-5 md:flex-row md:items-center md:justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/admin/stores/${sub.storeId}`}
                      className="font-display text-lg font-semibold text-ink hover:text-pine hover:underline"
                    >
                      {sub.storeName}
                    </Link>
                    <SubscriptionStatusBadge status={sub.status} />
                    <StoreStatusBadge status={sub.storeStatus} />
                    <Badge variant="neutral">
                      {sub.planName} (
                      {formatCurrency(sub.planPriceMonthly, sub.planCurrency)}/mo)
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-secondary">
                    <span className="font-mono">/{sub.storeSlug}</span> · Period
                    end: {formatAdminDate(sub.currentPeriodEnd)} · Cancel at
                    period end: {sub.cancelAtPeriodEnd ? "Yes" : "No"}
                  </p>
                  {sub.entitlements.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {sub.entitlements.map((ent) => (
                        <Badge key={ent.id} variant="neutral">
                          {ent.key}:{" "}
                          {ent.limitValue !== null
                            ? ent.limitValue
                            : ent.featureEnabled
                              ? "on"
                              : "off"}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openEditor(sub)}
                >
                  Edit Subscription
                </Button>
              </article>
            ))}
          </div>
        )}

        {meta.totalPages > 1 ? (
          <div className="flex items-center justify-between rounded-2xl border border-linen bg-white px-4 py-3 text-xs text-ink-secondary">
            <span>
              Page {meta.page} of {meta.totalPages} ({meta.total} subscriptions)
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
