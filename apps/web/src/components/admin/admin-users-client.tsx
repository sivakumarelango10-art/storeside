"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Search,
  Users,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import {
  AdminShell,
  formatAdminDate,
  PlatformRoleBadge,
} from "@/components/admin/admin-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getAdminApiErrorMessage as getApiErrorMessage } from "@/lib/api-client";
import { listAdminUsers } from "@/lib/api/admin";
import type {
  AdminUserSummary,
  PaginationMeta,
  PlatformRole,
} from "@/types/api";

export function AdminUsersClient() {
  const { isAuthenticated, profile, getAccessToken } = useAuth();
  const [users, setUsers] = React.useState<AdminUserSummary[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [roleFilter, setRoleFilter] = React.useState<PlatformRole | "all">(
    "all"
  );
  const [activeFilter, setActiveFilter] = React.useState<
    "all" | "active" | "suspended"
  >("all");
  const [searchInput, setSearchInput] = React.useState("");
  const [appliedSearch, setAppliedSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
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
        const res = await listAdminUsers(
          token,
          {
            page,
            limit: 20,
            ...(roleFilter !== "all" ? { platformRole: roleFilter } : {}),
            ...(activeFilter === "active"
              ? { isActive: true }
              : activeFilter === "suspended"
                ? { isActive: false }
                : {}),
            ...(appliedSearch ? { search: appliedSearch } : {}),
          },
          controller.signal
        );
        if (!active) return;
        setUsers(res.items);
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
    roleFilter,
    activeFilter,
    appliedSearch,
  ]);

  return (
    <AdminShell
      title="Platform Users"
      description="Inspect user profiles, store memberships, and manage account status or platform administrator access safely."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Platform Admin", href: "/admin" },
        { label: "Users" },
      ]}
    >
      <div className="space-y-5">
        <div className="flex flex-col gap-3 rounded-3xl border border-linen bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {(["all", "user", "super_admin"] as const).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => {
                  setRoleFilter(role);
                  setPage(1);
                }}
                className={
                  roleFilter === role
                    ? "rounded-full bg-pine px-3 py-1.5 text-xs font-semibold text-white"
                    : "rounded-full border border-linen bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink"
                }
              >
                {role === "all"
                  ? "All Roles"
                  : role === "super_admin"
                    ? "Super Admins"
                    : "Standard Users"}
              </button>
            ))}

            <span className="mx-1 hidden h-4 w-px bg-linen sm:inline-block" />

            {(["all", "active", "suspended"] as const).map((state) => (
              <button
                key={state}
                type="button"
                onClick={() => {
                  setActiveFilter(state);
                  setPage(1);
                }}
                className={
                  activeFilter === state
                    ? "rounded-full bg-surface-sage border border-[#cfe0d4] px-3 py-1.5 text-xs font-semibold text-pine"
                    : "rounded-full border border-linen bg-white px-3 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink"
                }
              >
                {state === "all"
                  ? "All Status"
                  : state === "active"
                    ? "Active"
                    : "Suspended"}
              </button>
            ))}
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              setAppliedSearch(searchInput.trim());
              setPage(1);
            }}
            className="flex w-full items-center gap-2 lg:w-72"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <Input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search email or name..."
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

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-20 animate-pulse rounded-3xl border border-linen bg-white"
              />
            ))}
          </div>
        ) : users.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-linen bg-white p-10 text-center">
            <Users className="mx-auto h-8 w-8 text-ink-muted" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-ink">No matching users</p>
            <p className="mt-1 text-xs text-ink-muted">
              No accounts matched your current filters.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {users.map((entry) => {
              const isSelf = profile?.id === entry.id;
              return (
                <article
                  key={entry.id}
                  className="flex flex-col gap-3 rounded-3xl border border-linen bg-white p-5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/admin/users/${entry.id}`}
                        className="font-semibold text-ink hover:text-pine hover:underline"
                      >
                        {entry.fullName || entry.email}
                      </Link>
                      {isSelf ? <Badge variant="neutral">You</Badge> : null}
                      <PlatformRoleBadge role={entry.platformRole} />
                      <Badge variant={entry.isActive ? "eco" : "warm"}>
                        {entry.isActive ? "Active" : "Suspended"}
                      </Badge>
                    </div>
                    <p className="font-mono text-xs text-ink-secondary">
                      {entry.email}
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      {entry.storeCount} store membership
                      {entry.storeCount === 1 ? "" : "s"} ·{" "}
                      {entry.ownedStoreCount} owned · {entry.orderCount} orders ·
                      Joined {formatAdminDate(entry.createdAt)}
                    </p>
                  </div>

                  <Link
                    href={`/admin/users/${entry.id}`}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-linen bg-white px-4 text-xs font-semibold text-ink transition-colors hover:bg-surface"
                  >
                    Manage User{" "}
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </article>
              );
            })}
          </div>
        )}

        {meta.totalPages > 1 ? (
          <div className="flex items-center justify-between rounded-2xl border border-linen bg-white px-4 py-3 text-xs text-ink-secondary">
            <span>
              Page {meta.page} of {meta.totalPages} ({meta.total} users)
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
