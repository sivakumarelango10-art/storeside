"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  CreditCard,
  FileSearch,
  Layers,
  LayoutDashboard,
  Lock,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs, type BreadcrumbItem } from "@/components/ui/breadcrumbs";
import type {
  PlatformRole,
  StoreStatus,
  SubscriptionStatus,
} from "@/types/api";

const ADMIN_NAV_ITEMS = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/stores", label: "Stores", icon: Store, exact: false },
  { href: "/admin/users", label: "Users", icon: Users, exact: false },
  { href: "/admin/plans", label: "Plans", icon: Layers, exact: false },
  {
    href: "/admin/subscriptions",
    label: "Subscriptions",
    icon: CreditCard,
    exact: false,
  },
  {
    href: "/admin/payments",
    label: "Payments & Outbox",
    icon: Activity,
    exact: false,
  },
  {
    href: "/admin/audit-logs",
    label: "Audit Logs",
    icon: FileSearch,
    exact: false,
  },
] as const;

export function formatAdminDate(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
  }).format(parsed);
}

export function formatAdminDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(parsed);
}

export function StoreStatusBadge({ status }: { status: StoreStatus }) {
  if (status === "active") {
    return <Badge variant="eco">Active</Badge>;
  }
  if (status === "suspended") {
    return <Badge variant="warm">Suspended</Badge>;
  }
  return <Badge variant="neutral">Archived</Badge>;
}

export function SubscriptionStatusBadge({
  status,
}: {
  status: SubscriptionStatus;
}) {
  if (status === "active") {
    return <Badge variant="eco">Active</Badge>;
  }
  if (status === "pending") {
    return <Badge variant="neutral">Pending</Badge>;
  }
  if (status === "past_due") {
    return <Badge variant="warm">Past due</Badge>;
  }
  if (status === "cancelled") {
    return <Badge variant="warm">Cancelled</Badge>;
  }
  return <Badge variant="neutral">Expired</Badge>;
}

export function PlatformRoleBadge({ role }: { role: PlatformRole }) {
  if (role === "super_admin") {
    return <Badge variant="solid">Super Admin</Badge>;
  }
  return <Badge variant="neutral">Standard User</Badge>;
}

interface AdminShellProps {
  title: string;
  description: string;
  breadcrumbs: readonly BreadcrumbItem[];
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

export function AdminShell({
  title,
  description,
  breadcrumbs,
  headerActions,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { isLoading, isAuthenticated, profile } = useAuth();

  React.useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      const nextTarget = encodeURIComponent(pathname || "/admin");
      router.replace(`/login?next=${nextTarget}`);
    }
  }, [isLoading, isAuthenticated, pathname, router]);

  if (isLoading || (!isAuthenticated && typeof window !== "undefined")) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="h-10 w-56 animate-pulse rounded-xl bg-surface-muted" />
        <div className="mt-6 grid gap-4 md:grid-cols-4">
          {[1, 2, 3, 4].map((slot) => (
            <div
              key={slot}
              className="h-28 animate-pulse rounded-3xl border border-linen bg-white"
            />
          ))}
        </div>
        <div className="mt-6 h-80 animate-pulse rounded-3xl border border-linen bg-white" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  if (profile && profile.platformRole !== "super_admin") {
    return (
      <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-[#e6cbc4] bg-white p-8 text-center shadow-xs">
          <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fdf7f5] text-[#9a3b29]">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="mt-4 font-display text-2xl font-semibold text-ink">
            Platform Administrator Access Required
          </h1>
          <p className="mx-auto mt-2 max-w-lg text-sm text-ink-secondary">
            This operations console is restricted to authorized platform
            administrators (`super_admin`). Store ownership or staff roles do
            not grant platform-wide administrative access.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/account"
              className="inline-flex h-10 items-center justify-center rounded-full border border-linen bg-white px-5 text-xs font-semibold text-ink transition-colors hover:bg-surface"
            >
              Go to My Account
            </Link>
            <Link
              href="/"
              className="inline-flex h-10 items-center justify-center rounded-full bg-pine px-5 text-xs font-semibold text-white transition-colors hover:bg-pine-hover"
            >
              Return to Storefront
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <Breadcrumbs items={breadcrumbs} />

      <div className="flex flex-col gap-4 border-b border-linen pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#d1e2d6] bg-surface-sage px-3 py-1 text-[11px] font-semibold tracking-wide text-pine uppercase">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Platform Operations Console
          </div>
          <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-ink">
            {title}
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink-secondary">
            {description}
          </p>
        </div>
        {headerActions ? (
          <div className="flex flex-wrap items-center gap-2">
            {headerActions}
          </div>
        ) : null}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[230px_1fr]">
        <aside aria-label="Platform Admin navigation">
          <nav className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0">
            {ADMIN_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = item.exact
                ? pathname === item.href
                : pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={
                    isActive
                      ? "inline-flex shrink-0 items-center gap-2.5 rounded-2xl border border-[#c7dbcd] bg-surface-sage px-3.5 py-2.5 text-sm font-semibold text-pine"
                      : "inline-flex shrink-0 items-center gap-2.5 rounded-2xl border border-transparent px-3.5 py-2.5 text-sm font-medium text-ink-secondary transition-colors hover:border-linen hover:bg-white hover:text-ink"
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="mt-6 hidden rounded-2xl border border-linen bg-surface/70 p-4 lg:block">
            <div className="flex items-center gap-2 text-xs font-semibold text-ink">
              <Activity className="h-3.5 w-3.5 text-pine" aria-hidden="true" />
              Admin Safeguards
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">
              Every state transition is enforced server-side via{" "}
              <span className="font-mono text-ink-secondary">@PlatformAdmin</span>{" "}
              and recorded into immutable <span className="font-mono">audit_logs</span>.
            </p>
          </div>
        </aside>

        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
