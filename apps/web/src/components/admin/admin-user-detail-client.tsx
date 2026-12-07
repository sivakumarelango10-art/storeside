"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, CheckCircle2, ShieldAlert } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { AdminConfirmModal } from "@/components/admin/admin-confirm-modal";
import {
  AdminShell,
  formatAdminDateTime,
  PlatformRoleBadge,
  StoreStatusBadge,
} from "@/components/admin/admin-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getAdminApiErrorMessage as getApiErrorMessage } from "@/lib/api-client";
import {
  getAdminUserDetail,
  reactivateAdminUser,
  suspendAdminUser,
  updateAdminUserRole,
} from "@/lib/api/admin";
import type { AdminUserDetail, PlatformRole } from "@/types/api";

type UserModalState =
  | { kind: "suspend" }
  | { kind: "reactivate" }
  | { kind: "role"; targetRole: PlatformRole }
  | null;

export function AdminUserDetailClient({ userId }: { userId: string }) {
  const { isAuthenticated, profile, getAccessToken, refreshProfile } =
    useAuth();

  const [userDetail, setUserDetail] = React.useState<AdminUserDetail | null>(
    null
  );
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = React.useState<string | null>(null);
  const [modalState, setModalState] = React.useState<UserModalState>(null);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!isAuthenticated || profile?.platformRole !== "super_admin" || !userId) {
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
        const res = await getAdminUserDetail(token, userId, controller.signal);
        if (!active) return;
        setUserDetail(res);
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
  }, [isAuthenticated, profile?.platformRole, getAccessToken, userId]);

  const isSelf = Boolean(profile?.id && userDetail?.id && profile.id === userDetail.id);

  const handleConfirm = async (reason: string) => {
    if (!userDetail || !modalState) return;
    const token = await getAccessToken();
    if (!token) {
      setErrorMessage("Session expired. Please sign in again.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setNoticeMessage(null);
    try {
      let updated: AdminUserDetail;
      if (modalState.kind === "suspend") {
        updated = await suspendAdminUser(token, userDetail.id, reason);
        setNoticeMessage("User account suspended and audit entry recorded.");
      } else if (modalState.kind === "reactivate") {
        updated = await reactivateAdminUser(token, userDetail.id, reason);
        setNoticeMessage("User account reactivated and audit entry recorded.");
      } else {
        updated = await updateAdminUserRole(
          token,
          userDetail.id,
          modalState.targetRole,
          reason
        );
        setNoticeMessage(
          `Updated platform role to "${modalState.targetRole}" and recorded audit entry.`
        );
        if (isSelf) {
          await refreshProfile();
        }
      }
      setUserDetail(updated);
      setModalState(null);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminShell
      title={userDetail?.fullName || userDetail?.email || "User Detail"}
      description="Inspect account status, store memberships, and manage administrative access with self-lockout and last-admin protections."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Platform Admin", href: "/admin" },
        { label: "Users", href: "/admin/users" },
        { label: userDetail?.email ?? "Detail" },
      ]}
      headerActions={
        <Link
          href="/admin/users"
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-linen bg-white px-4 text-xs font-semibold text-ink hover:bg-surface"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Users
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
        <div className="h-64 animate-pulse rounded-3xl border border-linen bg-white" />
      ) : userDetail ? (
        <div className="space-y-6">
          <section className="rounded-3xl border border-linen bg-white p-6">
            <div className="flex flex-col gap-4 border-b border-linen pb-5 md:flex-row md:items-start md:justify-between">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-2xl font-semibold text-ink">
                    {userDetail.fullName || userDetail.email}
                  </h2>
                  {isSelf ? <Badge variant="neutral">Your Account</Badge> : null}
                  <PlatformRoleBadge role={userDetail.platformRole} />
                  <Badge variant={userDetail.isActive ? "eco" : "warm"}>
                    {userDetail.isActive ? "Active" : "Suspended"}
                  </Badge>
                </div>
                <p className="font-mono text-xs text-ink-secondary">
                  {userDetail.email} · ID: {userDetail.id}
                </p>
                <p className="text-xs text-ink-muted">
                  Joined {formatAdminDateTime(userDetail.createdAt)} ·{" "}
                  {userDetail.orderCount} orders placed ·{" "}
                  {userDetail.ownedStoreCount} owned stores
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {userDetail.isActive ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={isSelf}
                    onClick={() => setModalState({ kind: "suspend" })}
                  >
                    Suspend Account
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => setModalState({ kind: "reactivate" })}
                  >
                    Reactivate Account
                  </Button>
                )}

                {userDetail.platformRole === "user" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!userDetail.isActive}
                    onClick={() =>
                      setModalState({ kind: "role", targetRole: "super_admin" })
                    }
                  >
                    Promote to Super Admin
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isSelf}
                    onClick={() =>
                      setModalState({ kind: "role", targetRole: "user" })
                    }
                  >
                    Demote to Standard User
                  </Button>
                )}
              </div>
            </div>

            {isSelf ? (
              <div className="mt-4 flex items-start gap-2 rounded-2xl border border-[#ebd9c1] bg-[#faf4eb] px-3.5 py-2.5 text-xs text-[#6d461d]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Self-protection enabled: administrators cannot suspend or
                  demote their own active administrator account.
                </span>
              </div>
            ) : null}
          </section>

          <section className="rounded-3xl border border-linen bg-white p-6">
            <h3 className="font-display text-lg font-semibold text-ink">
              Store Memberships ({userDetail.memberships.length})
            </h3>
            {userDetail.memberships.length === 0 ? (
              <p className="mt-4 text-xs text-ink-muted">
                This user does not belong to any merchant store.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-linen text-xs">
                {userDetail.memberships.map((membership) => (
                  <li
                    key={membership.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    <div>
                      <Link
                        href={`/admin/stores/${membership.storeId}`}
                        className="font-semibold text-ink hover:text-pine hover:underline"
                      >
                        {membership.storeName}
                      </Link>
                      <p className="font-mono text-[11px] text-ink-muted">
                        /{membership.storeSlug}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="neutral">{membership.role}</Badge>
                      <Badge
                        variant={
                          membership.status === "active" ? "eco" : "warm"
                        }
                      >
                        {membership.status}
                      </Badge>
                      <StoreStatusBadge status={membership.storeStatus} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-3xl border border-linen bg-white p-6">
            <h3 className="font-display text-lg font-semibold text-ink">
              Recent User Activity ({userDetail.recentAuditLogs.length})
            </h3>
            {userDetail.recentAuditLogs.length === 0 ? (
              <p className="mt-4 text-xs text-ink-muted">
                No audit log events recorded for this user yet.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-linen text-xs">
                {userDetail.recentAuditLogs.map((entry) => (
                  <li key={entry.id} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-pine">
                        {entry.action}
                      </span>
                      <span className="text-ink-muted">
                        {formatAdminDateTime(entry.createdAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-ink-secondary">
                      Resource: {entry.resourceType}
                      {entry.storeName ? ` · Store: ${entry.storeName}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}

      <AdminConfirmModal
        open={modalState !== null}
        title={
          modalState?.kind === "suspend"
            ? `Suspend ${userDetail?.email ?? ""}?`
            : modalState?.kind === "reactivate"
              ? `Reactivate ${userDetail?.email ?? ""}?`
              : modalState?.kind === "role" && modalState.targetRole === "super_admin"
                ? `Promote ${userDetail?.email ?? ""} to Super Admin?`
                : `Demote ${userDetail?.email ?? ""} to Standard User?`
        }
        description={
          modalState?.kind === "suspend"
            ? "Suspending immediately revokes authenticated API access (`403 ACCOUNT_INACTIVE`) until reactivated."
            : modalState?.kind === "reactivate"
              ? "Reactivating restores the user's authenticated access to storefront and permitted stores."
              : modalState?.kind === "role" && modalState.targetRole === "super_admin"
                ? "Granting super_admin gives full platform-wide control across all stores, users, plans, and audit logs."
                : "Removing super_admin revokes access to platform administration while keeping standard customer/merchant memberships."
        }
        confirmLabel="Confirm Action"
        tone={
          modalState?.kind === "suspend" ||
          (modalState?.kind === "role" && modalState.targetRole === "super_admin")
            ? "warning"
            : "primary"
        }
        isSubmitting={submitting}
        onConfirm={handleConfirm}
        onClose={() => setModalState(null)}
      />
    </AdminShell>
  );
}
