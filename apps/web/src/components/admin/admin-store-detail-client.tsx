"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, CheckCircle2, Info } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { AdminConfirmModal } from "@/components/admin/admin-confirm-modal";
import {
  AdminShell,
  formatAdminDateTime,
  PlatformRoleBadge,
  StoreStatusBadge,
  SubscriptionStatusBadge,
} from "@/components/admin/admin-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getAdminApiErrorMessage as getApiErrorMessage } from "@/lib/api-client";
import {
  getAdminStoreDetail,
  reactivateAdminStore,
  suspendAdminStore,
} from "@/lib/api/admin";
import { formatCurrency } from "@/lib/format";
import type { AdminStoreDetail } from "@/types/api";

export function AdminStoreDetailClient({ storeId }: { storeId: string }) {
  const { isAuthenticated, profile, getAccessToken } = useAuth();

  const [store, setStore] = React.useState<AdminStoreDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = React.useState<string | null>(null);
  const [modalType, setModalType] = React.useState<
    "suspend" | "reactivate" | null
  >(null);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!isAuthenticated || profile?.platformRole !== "super_admin" || !storeId) {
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
        const detail = await getAdminStoreDetail(
          token,
          storeId,
          controller.signal
        );
        if (!active) return;
        setStore(detail);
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
  }, [isAuthenticated, profile?.platformRole, getAccessToken, storeId]);

  const handleConfirm = async (reason: string) => {
    if (!store || !modalType) return;
    const token = await getAccessToken();
    if (!token) {
      setErrorMessage("Session expired. Please sign in again.");
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    setNoticeMessage(null);
    try {
      const updated =
        modalType === "suspend"
          ? await suspendAdminStore(token, store.id, reason)
          : await reactivateAdminStore(token, store.id, reason);
      setStore(updated);
      setNoticeMessage(
        modalType === "suspend"
          ? "Store suspended and audit entry recorded."
          : "Store reactivated and audit entry recorded."
      );
      setModalType(null);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminShell
      title={store ? store.name : "Store Detail"}
      description="Inspect merchant memberships, catalog & order volume, subscription entitlements, and moderation status."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Platform Admin", href: "/admin" },
        { label: "Stores", href: "/admin/stores" },
        { label: store?.name ?? "Detail" },
      ]}
      headerActions={
        <Link
          href="/admin/stores"
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-linen bg-white px-4 text-xs font-semibold text-ink hover:bg-surface"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Stores
        </Link>
      }
    >
      {errorMessage ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {noticeMessage ? (
        <div
          role="status"
          className="mb-4 flex items-start gap-2 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{noticeMessage}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="h-72 animate-pulse rounded-3xl border border-linen bg-white" />
      ) : store ? (
        <div className="space-y-6">
          <section className="rounded-3xl border border-linen bg-white p-6">
            <div className="flex flex-col gap-4 border-b border-linen pb-5 md:flex-row md:items-start md:justify-between">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-2xl font-semibold text-ink">
                    {store.name}
                  </h2>
                  <StoreStatusBadge status={store.status} />
                </div>
                <p className="text-xs text-ink-secondary">
                  Slug: <span className="font-mono">/{store.slug}</span> · Currency:{" "}
                  {store.defaultCurrency} · Timezone: {store.timezone}
                </p>
                <p className="text-xs text-ink-muted">
                  Owner:{" "}
                  <Link
                    href={`/admin/users/${store.owner.id}`}
                    className="font-medium text-pine hover:underline"
                  >
                    {store.owner.fullName
                      ? `${store.owner.fullName} (${store.owner.email})`
                      : store.owner.email}
                  </Link>{" "}
                  · Created {formatAdminDateTime(store.createdAt)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {store.status === "active" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setModalType("suspend")}
                  >
                    Suspend Store
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => setModalType("reactivate")}
                  >
                    Reactivate Store
                  </Button>
                )}
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-linen bg-surface/60 p-4">
                <p className="text-xs font-medium text-ink-muted">Products</p>
                <p className="mt-1 font-display text-2xl font-semibold text-ink">
                  {store.productCount}
                </p>
              </div>
              <div className="rounded-2xl border border-linen bg-surface/60 p-4">
                <p className="text-xs font-medium text-ink-muted">Orders</p>
                <p className="mt-1 font-display text-2xl font-semibold text-ink">
                  {store.orderCount}
                </p>
              </div>
              <div className="rounded-2xl border border-linen bg-surface/60 p-4">
                <p className="text-xs font-medium text-ink-muted">Team Members</p>
                <p className="mt-1 font-display text-2xl font-semibold text-ink">
                  {store.memberCount}
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-start gap-2 rounded-2xl border border-linen bg-surface/50 px-3.5 py-2.5 text-xs text-ink-secondary">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-pine" aria-hidden="true" />
              <span>
                Lifecycle states use canonical <span className="font-mono">StoreStatus</span>{" "}
                (`active`, `suspended`, `archived`). Pre-launch approval moderation requires a separate additive `approval_status` migration (pending approval).
              </span>
            </div>
          </section>

          <div className="grid gap-6 xl:grid-cols-2">
            {/* Memberships */}
            <section className="rounded-3xl border border-linen bg-white p-6">
              <h3 className="font-display text-lg font-semibold text-ink">
                Store Members ({store.members.length})
              </h3>
              <ul className="mt-4 divide-y divide-linen">
                {store.members.map((member) => (
                  <li
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
                  >
                    <div>
                      <Link
                        href={`/admin/users/${member.userId}`}
                        className="font-semibold text-ink hover:text-pine hover:underline"
                      >
                        {member.fullName ?? member.email}
                      </Link>
                      <p className="text-ink-muted">{member.email}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="neutral">{member.role}</Badge>
                      <Badge
                        variant={member.status === "active" ? "eco" : "warm"}
                      >
                        {member.status}
                      </Badge>
                      <PlatformRoleBadge role={member.userPlatformRole} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            {/* Subscriptions */}
            <section className="rounded-3xl border border-linen bg-white p-6">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-semibold text-ink">
                  Subscriptions
                </h3>
                <Link
                  href="/admin/subscriptions"
                  className="text-xs font-semibold text-pine hover:underline"
                >
                  Manage subscriptions
                </Link>
              </div>
              {store.subscriptions.length === 0 ? (
                <p className="mt-4 text-xs text-ink-muted">
                  No subscriptions recorded for this store.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {store.subscriptions.map((sub) => (
                    <div
                      key={sub.id}
                      className="rounded-2xl border border-linen bg-surface/60 p-4 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-ink">
                          {sub.planName} ({sub.planCode})
                        </span>
                        <SubscriptionStatusBadge status={sub.status} />
                      </div>
                      <p className="mt-1 text-ink-muted">
                        Period end: {formatAdminDateTime(sub.currentPeriodEnd)} ·
                        Cancel at period end:{" "}
                        {sub.cancelAtPeriodEnd ? "Yes" : "No"}
                      </p>
                      {sub.entitlements.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {sub.entitlements.map((ent) => (
                            <Badge key={ent.id} variant="neutral">
                              {ent.key}:{" "}
                              {ent.limitValue !== null
                                ? ent.limitValue
                                : ent.featureEnabled
                                  ? "Enabled"
                                  : "Disabled"}
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Recent Orders */}
          <section className="rounded-3xl border border-linen bg-white p-6">
            <h3 className="font-display text-lg font-semibold text-ink">
              Recent Store Orders ({store.recentOrders.length})
            </h3>
            {store.recentOrders.length === 0 ? (
              <p className="mt-4 text-xs text-ink-muted">
                No orders placed for this store yet.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-linen text-xs">
                {store.recentOrders.map((order) => (
                  <li
                    key={order.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <div>
                      <span className="font-mono font-semibold text-ink">
                        {order.orderNumber}
                      </span>
                      <span className="ml-2 text-ink-muted">
                        {formatAdminDateTime(order.placedAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="neutral">{order.status}</Badge>
                      <Badge variant="neutral">{order.paymentStatus}</Badge>
                      <span className="font-semibold text-ink">
                        {formatCurrency(order.grandTotal, order.currency)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Store Audit Logs */}
          <section className="rounded-3xl border border-linen bg-white p-6">
            <h3 className="font-display text-lg font-semibold text-ink">
              Store Audit Trail ({store.recentAuditLogs.length})
            </h3>
            {store.recentAuditLogs.length === 0 ? (
              <p className="mt-4 text-xs text-ink-muted">
                No audit entries recorded for this store yet.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-linen text-xs">
                {store.recentAuditLogs.map((entry) => (
                  <li key={entry.id} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-pine">
                        {entry.action}
                      </span>
                      <span className="text-ink-muted">
                        {entry.actorEmail ?? "System"} ·{" "}
                        {formatAdminDateTime(entry.createdAt)}
                      </span>
                    </div>
                    {entry.afterData ? (
                      <pre className="mt-2 overflow-x-auto rounded-xl bg-surface px-3 py-2 text-[11px] text-ink-secondary">
                        {JSON.stringify(entry.afterData, null, 2)}
                      </pre>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}

      <AdminConfirmModal
        open={modalType !== null}
        title={
          modalType === "suspend"
            ? `Suspend "${store?.name ?? ""}"?`
            : `Reactivate "${store?.name ?? ""}"?`
        }
        description={
          modalType === "suspend"
            ? "Suspending disables public storefront purchases and blocks merchant write operations while keeping store records intact."
            : "Reactivating restores active storefront availability and merchant operations."
        }
        confirmLabel={
          modalType === "suspend" ? "Confirm Suspend" : "Confirm Reactivate"
        }
        tone={modalType === "suspend" ? "warning" : "primary"}
        isSubmitting={submitting}
        onConfirm={handleConfirm}
        onClose={() => setModalType(null)}
      />
    </AdminShell>
  );
}
