"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  Bell,
  ChevronDown,
  ChevronRight,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Search,
  Settings,
  ShieldAlert,
  ShoppingCart,
  Store,
  UserCircle2,
  Users,
  X,
} from "lucide-react";
import { useAdmin } from "@/components/providers/admin-provider";
import { cn } from "@/lib/utils";

interface AdminNavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  matchPrefix: string;
}

const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    label: "Overview",
    href: "/admin/dashboard",
    icon: LayoutDashboard,
    matchPrefix: "/admin/dashboard",
  },
  {
    label: "Sellers",
    href: "/admin/sellers",
    icon: Store,
    matchPrefix: "/admin/sellers",
  },
  {
    label: "Customers",
    href: "/admin/customers",
    icon: Users,
    matchPrefix: "/admin/customers",
  },
  {
    label: "Products",
    href: "/admin/products",
    icon: Package,
    matchPrefix: "/admin/products",
  },
  {
    label: "Orders",
    href: "/admin/orders",
    icon: ShoppingCart,
    matchPrefix: "/admin/orders",
  },
  {
    label: "Categories",
    href: "/admin/categories",
    icon: FolderTree,
    matchPrefix: "/admin/categories",
  },
  {
    label: "Activity Logs",
    href: "/admin/activity",
    icon: Activity,
    matchPrefix: "/admin/activity",
  },
  {
    label: "Settings",
    href: "/admin/settings",
    icon: Settings,
    matchPrefix: "/admin/settings",
  },
];

function getBreadcrumbSegments(pathname: string): { label: string; href: string }[] {
  const segments: { label: string; href: string }[] = [
    { label: "Admin", href: "/admin/dashboard" },
  ];

  const matched = ADMIN_NAV_ITEMS.find(
    (item) =>
      pathname === item.href || pathname.startsWith(`${item.matchPrefix}/`),
  );

  if (matched) {
    segments.push({ label: matched.label, href: matched.href });
    if (pathname !== matched.href && pathname.startsWith(`${matched.matchPrefix}/`)) {
      const remainder = pathname.slice(matched.matchPrefix.length + 1);
      segments.push({
        label: decodeURIComponent(remainder),
        href: pathname,
      });
    }
  }

  return segments;
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    platformSettings,
    globalSearchQuery,
    setGlobalSearchQuery,
    products,
    sellers,
    crossSellerOrders,
  } = useAdmin();

  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [notificationsOpen, setNotificationsOpen] = React.useState(false);
  const [profileOpen, setProfileOpen] = React.useState(false);
  const [logoutNoticeOpen, setLogoutNoticeOpen] = React.useState(false);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileNavOpen(false);
        setNotificationsOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const flaggedCount = React.useMemo(
    () =>
      products.filter((item) => item.moderationStatus !== "Clear").length,
    [products],
  );
  const pendingSellersCount = React.useMemo(
    () => sellers.filter((s) => s.status === "Demo Pending").length,
    [sellers],
  );
  const totalAlerts = flaggedCount + pendingSellersCount;

  const breadcrumbs = React.useMemo(
    () => getBreadcrumbSegments(pathname),
    [pathname],
  );

  const isNavActive = (item: AdminNavItem) =>
    pathname === item.href || pathname.startsWith(`${item.matchPrefix}/`);

  const handleQuickSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = globalSearchQuery.trim();
    if (!q) return;
    if (q.toUpperCase().startsWith("SS-")) {
      router.push("/admin/orders");
    } else {
      router.push("/admin/products");
    }
  };

  return (
    <div className="min-h-[calc(100vh-140px)] bg-zinc-50 text-zinc-950">
      {/* Unsecured Frontend Demo Warning Strip */}
      <div className="border-b border-zinc-200 bg-zinc-950 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
            <span>
              <strong>Frontend Demo Administration:</strong> Interactive UI
              preview only. Not a secured admin environment; no server
              authorization is enforced.
            </span>
          </div>
          <Link
            href="/"
            className="font-medium text-zinc-300 underline-offset-2 hover:text-white hover:underline"
          >
            Return to Storefront
          </Link>
        </div>
      </div>

      {/* Top Admin Header */}
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-900 hover:bg-zinc-100 lg:hidden"
              aria-label={mobileNavOpen ? "Close admin menu" : "Open admin menu"}
              aria-expanded={mobileNavOpen}
            >
              {mobileNavOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>

            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-950 text-xs font-bold tracking-tight text-white">
                SS
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-display text-base font-semibold text-zinc-950">
                    {platformSettings.platformName} Admin
                  </span>
                  <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-700">
                    Demo
                  </span>
                </div>
                <nav
                  aria-label="Admin breadcrumb"
                  className="flex items-center gap-1 text-xs text-zinc-500"
                >
                  {breadcrumbs.map((crumb, idx) => (
                    <React.Fragment key={crumb.href}>
                      {idx > 0 && <ChevronRight className="h-3 w-3" />}
                      <Link
                        href={crumb.href}
                        className={cn(
                          "hover:text-zinc-950",
                          idx === breadcrumbs.length - 1 &&
                            "font-medium text-zinc-900",
                        )}
                      >
                        {crumb.label}
                      </Link>
                    </React.Fragment>
                  ))}
                </nav>
              </div>
            </div>
          </div>

          {/* Search, Notifications & Admin Profile */}
          <div className="flex flex-wrap items-center gap-2.5">
            <form
              onSubmit={handleQuickSearchSubmit}
              className="relative hidden sm:block"
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={globalSearchQuery}
                onChange={(e) => setGlobalSearchQuery(e.target.value)}
                placeholder="Search platform..."
                aria-label="Search platform admin"
                className="h-9 w-56 rounded-full border border-zinc-200 bg-zinc-50 pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
            </form>

            {/* Demo Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen((prev) => !prev);
                  setProfileOpen(false);
                }}
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50"
                aria-label="Admin demo notifications"
                aria-expanded={notificationsOpen}
              >
                <Bell className="h-4 w-4" />
                {totalAlerts > 0 && (
                  <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-zinc-950 px-1 text-[10px] font-semibold text-white">
                    {totalAlerts}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="absolute right-0 z-30 mt-2 w-72 rounded-2xl border border-zinc-200 bg-white p-4 shadow-lg">
                  <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                      Demo Alerts
                    </p>
                    <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600">
                      Demo Data
                    </span>
                  </div>
                  <div className="mt-3 space-y-2 text-xs">
                    <div className="rounded-xl bg-zinc-50 p-2.5">
                      <p className="font-medium text-zinc-900">
                        {flaggedCount} moderated / flagged product
                        {flaggedCount === 1 ? "" : "s"}
                      </p>
                      <p className="mt-0.5 text-zinc-500">
                        Review overrides in Products moderation.
                      </p>
                    </div>
                    <div className="rounded-xl bg-zinc-50 p-2.5">
                      <p className="font-medium text-zinc-900">
                        {crossSellerOrders.length} total demo orders tracked
                      </p>
                      <p className="mt-0.5 text-zinc-500">
                        {pendingSellersCount} seller
                        {pendingSellersCount === 1 ? "" : "s"} in Demo Pending
                        status.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Admin Profile Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((prev) => !prev);
                  setNotificationsOpen(false);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900 hover:bg-zinc-50"
                aria-label="Admin profile menu"
                aria-expanded={profileOpen}
              >
                <UserCircle2 className="h-4 w-4 text-zinc-700" />
                <span className="hidden sm:inline">Platform Operator</span>
                <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 z-30 mt-2 w-60 rounded-2xl border border-zinc-200 bg-white p-3 shadow-lg">
                  <div className="border-b border-zinc-100 px-2 pb-2.5">
                    <p className="text-sm font-semibold text-zinc-950">
                      Demo Operator
                    </p>
                    <p className="truncate text-xs text-zinc-500">
                      {platformSettings.supportEmail}
                    </p>
                  </div>
                  <div className="mt-2 space-y-1">
                    <Link
                      href="/admin/settings"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                    >
                      <Settings className="h-3.5 w-3.5 text-zinc-500" />
                      Platform Settings
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        setLogoutNoticeOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-zinc-900 hover:bg-zinc-100"
                    >
                      <LogOut className="h-3.5 w-3.5 text-zinc-600" />
                      Demo Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Demo-only Logout Notice */}
      {logoutNoticeOpen && (
        <div className="border-b border-zinc-200 bg-zinc-100">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs text-zinc-800 sm:px-6 lg:px-8">
            <p>
              <strong>Demo-Only Logout:</strong> Admin authentication and
              session enforcement are not connected in this frontend preview.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLogoutNoticeOpen(false)}
                className="rounded-full border border-zinc-300 bg-white px-3 py-1 font-medium text-zinc-800 hover:bg-zinc-50"
              >
                Dismiss
              </button>
              <Link
                href="/"
                className="rounded-full bg-zinc-950 px-3.5 py-1 font-medium text-white hover:bg-zinc-800"
              >
                Exit to Storefront
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="border-b border-zinc-200 bg-white px-4 py-4 lg:hidden">
          <nav aria-label="Admin mobile navigation" className="space-y-1">
            {ADMIN_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileNavOpen(false)}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-zinc-950 text-white"
                      : "text-zinc-700 hover:bg-zinc-100",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
      )}

      {/* Main Container */}
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:gap-8 lg:px-8 lg:py-8">
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 lg:block">
          <div className="sticky top-24 space-y-5 rounded-3xl border border-zinc-200 bg-white p-4 shadow-xs">
            <div className="rounded-2xl bg-zinc-50 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Platform Console
              </p>
              <p className="mt-1 font-display text-base font-semibold text-zinc-950">
                {platformSettings.platformName}
              </p>
              <p className="mt-0.5 text-xs text-zinc-600">
                {sellers.length} demo stores · {products.length} catalog SKUs
              </p>
            </div>

            <nav aria-label="Admin sidebar navigation" className="space-y-1">
              {ADMIN_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors",
                      active
                        ? "bg-zinc-950 text-white shadow-xs"
                        : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="border-t border-zinc-200 pt-4">
              <p className="px-2 text-[11px] leading-relaxed text-zinc-500">
                Frontend demo state is stored locally in this browser. No
                backend APIs or real permissions are active.
              </p>
            </div>
          </div>
        </aside>

        {/* Page Content */}
        <main id="main-content" className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}
