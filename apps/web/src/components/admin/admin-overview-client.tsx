"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  CreditCard,
  Layers,
  Package,
  RefreshCw,
  ShoppingBag,
  Store,
  Users,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import {
  AdminShell,
  formatAdminDateTime,
  StoreStatusBadge,
} from "@/components/admin/admin-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getAdminApiErrorMessage as getApiErrorMessage } from "@/lib/api-client";
import { getAdminDashboard } from "@/lib/api/admin";
import { formatCurrency } from "@/lib/format";
import type { AdminDashboardView } from "@/types/api";

export function AdminOverviewClient() {
  const { isAuthenticated, profile, getAccessToken } = useAuth();
  const [dashboard, setDashboard] = React.useState<AdminDashboardView | null>(
    null
  );
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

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
        const res = await getAdminDashboard(token, controller.signal);
        if (!active) return;
        setDashboard(res);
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
  }, [isAuthenticated, profile?.platformRole, getAccessToken, reloadNonce]);

  return (
    <AdminShell
      title="Platform Overview"
      description="Real-time cross-tenant counts, simulated demo checkout volume, and recent administrative activity."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Platform Admin" },
      ]}
      headerActions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setReloadNonce((n) => n + 1)}
          disabled={loading}
        >
          <RefreshCw
            className={loading ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"}
            aria-hidden="true"
          />
          Refresh
        </Button>
      }
    >
      {errorMessage ? (
        <div
          role="alert"
          className="mb-6 flex items-start gap-2 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-sm text-[#9a3b29]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {loading && !dashboard ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4, 5, 6].map((slot) => (
            <div
              key={slot}
              className="h-32 animate-pulse rounded-3xl border border-linen bg-white"
            />
          ))}
        </div>
      ) : dashboard ? (
        <div className="space-y-6">
          {/* Primary KPI cards */}
          <section
            aria-label="Platform metrics"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          >
            <div className="rounded-3xl border border-linen bg-white p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                  Users
                </span>
                <Users className="h-4 w-4 text-pine" aria-hidden="true" />
              </div>
              <p className="mt-3 font-display text-3xl font-semibold text-ink">
                {dashboard.metrics.totalUsers}
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                {dashboard.metrics.activeUsers} active ·{" "}
                {dashboard.metrics.suspendedUsers} suspended ·{" "}
                {dashboard.metrics.superAdmins} super admin
                {dashboard.metrics.superAdmins === 1 ? "" : "s"}
              </p>
            </div>

            <div className="rounded-3xl border border-linen bg-white p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                  Stores
                </span>
                <Store className="h-4 w-4 text-pine" aria-hidden="true" />
              </div>
              <p className="mt-3 font-display text-3xl font-semibold text-ink">
                {dashboard.metrics.totalStores}
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                {dashboard.metrics.activeStores} active ·{" "}
                {dashboard.metrics.suspendedStores} suspended ·{" "}
                {dashboard.metrics.archivedStores} archived
              </p>
            </div>

            <div className="rounded-3xl border border-linen bg-white p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                  Catalog Products
                </span>
                <Package className="h-4 w-4 text-pine" aria-hidden="true" />
              </div>
              <p className="mt-3 font-display text-3xl font-semibold text-ink">
                {dashboard.metrics.totalProducts}
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                {dashboard.metrics.publishedProducts} active storefront products
              </p>
            </div>

            <div className="rounded-3xl border border-linen bg-white p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                  Orders
                </span>
                <ShoppingBag className="h-4 w-4 text-pine" aria-hidden="true" />
              </div>
              <p className="mt-3 font-display text-3xl font-semibold text-ink">
                {dashboard.metrics.totalOrders}
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                Confirmed: {dashboard.ordersByStatus.confirmed ?? 0} · Delivered:{" "}
                {dashboard.ordersByStatus.delivered ?? 0}
              </p>
            </div>

            <div className="rounded-3xl border border-linen bg-white p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                  Active Subscriptions
                </span>
                <CreditCard className="h-4 w-4 text-pine" aria-hidden="true" />
              </div>
              <p className="mt-3 font-display text-3xl font-semibold text-ink">
                {dashboard.metrics.activeSubscriptions}
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                {dashboard.metrics.totalPlans} platform plan
                {dashboard.metrics.totalPlans === 1 ? "" : "s"} configured
              </p>
            </div>

            <div className="rounded-3xl border border-linen bg-white p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                  Revenue Separation
                </span>
                <Layers className="h-4 w-4 text-pine" aria-hidden="true" />
              </div>
              <p className="mt-3 font-display text-2xl font-semibold text-ink">
                {formatCurrency(dashboard.revenueSummary.collectedRealRevenue, "INR")}
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                Live collected · Demo simulated:{" "}
                <span className="font-semibold text-ink">
                  {formatCurrency(
                    dashboard.revenueSummary.simulatedDemoPaidTotal,
                    "INR"
                  )}
                </span>{" "}
                ({dashboard.revenueSummary.simulatedDemoOrderCount} orders)
              </p>
            </div>
          </section>

          <div className="rounded-2xl border border-[#ebd9c1] bg-[#faf4eb] px-4 py-3 text-xs text-[#6d461d]">
            <span className="font-semibold">Payment Telemetry Notice: </span>
            {dashboard.revenueSummary.disclaimer}
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            {/* Recent Stores */}
            <section className="rounded-3xl border border-linen bg-white p-6">
              <div className="flex items-center justify-between gap-2 border-b border-linen pb-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-ink">
                    Recent Stores
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Latest merchant storefronts provisioned on the platform
                  </p>
                </div>
                <Link
                  href="/admin/stores"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-pine hover:underline"
                >
                  View all <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              {dashboard.recentStores.length === 0 ? (
                <p className="mt-4 rounded-2xl border border-dashed border-linen bg-surface/50 px-4 py-6 text-center text-xs text-ink-muted">
                  No stores have been created yet.
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-linen">
                  {dashboard.recentStores.map((store) => (
                    <li
                      key={store.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/admin/stores/${store.id}`}
                          className="font-semibold text-ink hover:text-pine hover:underline"
                        >
                          {store.name}
                        </Link>
                        <p className="text-xs text-ink-muted">
                          /{store.slug} · Owner: {store.owner.email}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="neutral">
                          {store.currentSubscription?.planName ?? "No plan"}
                        </Badge>
                        <StoreStatusBadge status={store.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Recent Orders */}
            <section className="rounded-3xl border border-linen bg-white p-6">
              <div className="flex items-center justify-between gap-2 border-b border-linen pb-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-ink">
                    Recent Orders
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Cross-store order activity (simulated demo gateway tagged)
                  </p>
                </div>
              </div>

              {dashboard.recentOrders.length === 0 ? (
                <p className="mt-4 rounded-2xl border border-dashed border-linen bg-surface/50 px-4 py-6 text-center text-xs text-ink-muted">
                  No orders have been placed across the platform yet.
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-linen">
                  {dashboard.recentOrders.map((order) => (
                    <li
                      key={order.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-ink">
                          {order.orderNumber}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {order.storeName} · {formatAdminDateTime(order.placedAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {order.isSimulatedDemo ? (
                          <Badge variant="warm">Demo</Badge>
                        ) : null}
                        <Badge variant="neutral">{order.status}</Badge>
                        <span className="text-xs font-semibold text-ink">
                          {formatCurrency(order.grandTotal, order.currency)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Recent Audit Logs */}
          <section className="rounded-3xl border border-linen bg-white p-6">
            <div className="flex items-center justify-between gap-2 border-b border-linen pb-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-ink">
                  Recent Audit Activity
                </h2>
                <p className="text-xs text-ink-muted">
                  Latest immutable records across platform and merchant resources
                </p>
              </div>
              <Link
                href="/admin/audit-logs"
                className="inline-flex items-center gap-1 text-xs font-semibold text-pine hover:underline"
              >
                Open explorer{" "}
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {dashboard.recentAuditLogs.length === 0 ? (
              <p className="mt-4 rounded-2xl border border-dashed border-linen bg-surface/50 px-4 py-6 text-center text-xs text-ink-muted">
                No audit log events have been recorded yet.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-linen">
                {dashboard.recentAuditLogs.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-pine">
                        {entry.action}
                      </span>
                      <span className="mx-1.5 text-ink-muted">·</span>
                      <span className="text-ink-secondary">
                        {entry.resourceType}
                        {entry.storeName ? ` (${entry.storeName})` : ""}
                      </span>
                    </div>
                    <div className="text-ink-muted">
                      {entry.actorEmail ?? "System"} ·{" "}
                      {formatAdminDateTime(entry.createdAt)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </AdminShell>
  );
}
