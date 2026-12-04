"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Boxes,
  ChevronDown,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  ShoppingBag,
  Store,
  UserCircle2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useSeller } from "@/components/providers/seller-provider";
import { LOW_STOCK_THRESHOLD } from "@/data/seller";
import { cn } from "@/lib/utils";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  matchPrefix: string;
}

const SELLER_NAV_ITEMS: NavItem[] = [
  {
    label: "Dashboard",
    href: "/seller/dashboard",
    icon: LayoutDashboard,
    matchPrefix: "/seller/dashboard",
  },
  {
    label: "Products",
    href: "/seller/products",
    icon: Package,
    matchPrefix: "/seller/products",
  },
  {
    label: "Inventory",
    href: "/seller/inventory",
    icon: Boxes,
    matchPrefix: "/seller/inventory",
  },
  {
    label: "Orders",
    href: "/seller/orders",
    icon: ShoppingBag,
    matchPrefix: "/seller/orders",
  },
  {
    label: "Store Settings",
    href: "/seller/settings",
    icon: Settings,
    matchPrefix: "/seller/settings",
  },
];

export function SellerShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    activeStore,
    activeSellerSlug,
    setActiveSellerSlug,
    availableStores,
    activeStoreProducts,
    activeStoreOrders,
  } = useSeller();

  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [notificationsOpen, setNotificationsOpen] = React.useState(false);
  const [profileOpen, setProfileOpen] = React.useState(false);
  const [logoutNoticeVisible, setLogoutNoticeVisible] = React.useState(false);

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

  const lowStockProducts = React.useMemo(
    () =>
      activeStoreProducts.filter(
        (product) => product.stockCount <= LOW_STOCK_THRESHOLD,
      ),
    [activeStoreProducts],
  );

  const pendingOrdersCount = React.useMemo(
    () =>
      activeStoreOrders.filter(
        (order) =>
          order.status === "Pending" || order.status === "Processing",
      ).length,
    [activeStoreOrders],
  );

  const totalAlertsCount = lowStockProducts.length + pendingOrdersCount;

  const isNavActive = (item: NavItem) =>
    pathname === item.href || pathname.startsWith(`${item.matchPrefix}/`);

  return (
    <div className="min-h-[calc(100vh-140px)] bg-surface/50">
      {/* Top Seller Utility Bar */}
      <div className="border-b border-linen bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-linen bg-surface text-ink transition-colors hover:bg-surface-muted lg:hidden"
              aria-label={mobileNavOpen ? "Close seller menu" : "Open seller menu"}
              aria-expanded={mobileNavOpen}
            >
              {mobileNavOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>

            <div className="flex items-center gap-3">
              <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-linen bg-surface-muted">
                <Image
                  src={activeStore.logo}
                  alt={activeStore.logoAlt}
                  fill
                  sizes="40px"
                  unoptimized={!activeStore.logo.startsWith("/")}
                  className="object-cover"
                />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-display text-base font-semibold text-ink sm:text-lg">
                    {activeStore.name}
                  </span>
                  <Badge variant="eco">Demo Seller</Badge>
                </div>
                <p className="truncate text-xs text-ink-muted">
                  {activeStore.handle} · {activeStore.location}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {/* Demo Seller Selector */}
            <div className="flex items-center gap-2 rounded-full border border-linen bg-surface px-3 py-1.5">
              <Store className="h-4 w-4 shrink-0 text-pine" />
              <label htmlFor="demo-seller-selector" className="sr-only">
                Select demo seller workspace
              </label>
              <select
                id="demo-seller-selector"
                value={activeSellerSlug}
                onChange={(event) => {
                  setActiveSellerSlug(event.target.value);
                  setLogoutNoticeVisible(false);
                }}
                className="bg-transparent pr-1 text-xs font-medium text-ink focus:outline-none sm:text-sm"
              >
                {availableStores.map((store) => (
                  <option key={store.slug} value={store.slug}>
                    {store.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Storefront Preview Link */}
            <Link
              href={`/store/${activeStore.slug}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-linen bg-white px-3.5 text-xs font-medium text-ink transition-colors hover:border-pine/40 hover:bg-surface sm:text-sm"
            >
              <span>Preview Storefront</span>
              <ExternalLink className="h-3.5 w-3.5 text-pine" />
            </Link>

            {/* Demo Notification Indicator */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen((prev) => !prev);
                  setProfileOpen(false);
                }}
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-linen bg-white text-ink transition-colors hover:bg-surface"
                aria-label="Toggle demo notifications"
                aria-expanded={notificationsOpen}
              >
                <Bell className="h-4 w-4" />
                {totalAlertsCount > 0 && (
                  <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-pine px-1 text-[10px] font-semibold text-white">
                    {totalAlertsCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="absolute right-0 z-30 mt-2 w-72 rounded-2xl border border-linen bg-white p-4 shadow-lg">
                  <div className="flex items-center justify-between border-b border-linen pb-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Demo Notifications
                    </p>
                    <Badge variant="neutral">Local</Badge>
                  </div>
                  <div className="mt-3 space-y-2.5 text-xs">
                    <div className="rounded-xl bg-surface p-2.5">
                      <p className="font-medium text-ink">
                        {pendingOrdersCount} active order
                        {pendingOrdersCount === 1 ? "" : "s"} awaiting
                        fulfillment
                      </p>
                      <p className="mt-0.5 text-ink-muted">
                        Review in Orders to update demo fulfillment status.
                      </p>
                    </div>
                    <div className="rounded-xl bg-surface p-2.5">
                      <p className="font-medium text-ink">
                        {lowStockProducts.length} low or out-of-stock SKU
                        {lowStockProducts.length === 1 ? "" : "s"}
                      </p>
                      <p className="mt-0.5 text-ink-muted">
                        Adjust stock levels in Inventory when restocked.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Profile Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((prev) => !prev);
                  setNotificationsOpen(false);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-linen bg-white px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface"
                aria-label="Seller profile menu"
                aria-expanded={profileOpen}
              >
                <UserCircle2 className="h-4 w-4 text-pine" />
                <span className="hidden sm:inline">Studio Owner</span>
                <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 z-30 mt-2 w-64 rounded-2xl border border-linen bg-white p-3 shadow-lg">
                  <div className="border-b border-linen px-2 pb-2.5">
                    <p className="text-sm font-semibold text-ink">
                      {activeStore.name}
                    </p>
                    <p className="truncate text-xs text-ink-muted">
                      {activeStore.contactEmail}
                    </p>
                  </div>
                  <div className="mt-2 space-y-1">
                    <Link
                      href="/seller/settings"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface"
                    >
                      <Settings className="h-3.5 w-3.5 text-ink-muted" />
                      Store Settings
                    </Link>
                    <Link
                      href={`/store/${activeStore.slug}`}
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-ink-muted" />
                      Public Storefront
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        setLogoutNoticeVisible(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-amber-warm transition-colors hover:bg-surface"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Demo Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Demo Sign-Out Notice (No fake auth) */}
      {logoutNoticeVisible && (
        <div className="border-b border-linen bg-surface-sage/70">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs text-ink sm:px-6 lg:px-8">
            <p>
              <strong>Demo Workspace Notice:</strong> Seller authentication is
              not connected in this frontend preview. Switch demo stores above
              or return to the customer storefront.
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLogoutNoticeVisible(false)}
              >
                Dismiss
              </Button>
              <Link
                href="/stores"
                className="inline-flex h-9 items-center rounded-full bg-pine px-4 text-xs font-medium text-white hover:bg-pine-hover"
              >
                Back to Stores
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="border-b border-linen bg-white px-4 py-4 lg:hidden">
          <nav aria-label="Seller mobile navigation" className="space-y-1">
            {SELLER_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileNavOpen(false)}
                  className={cn(
                    "flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-pine text-white"
                      : "text-ink hover:bg-surface",
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>
      )}

      {/* Main Layout Shell */}
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:gap-8 lg:px-8 lg:py-8">
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 lg:block">
          <div className="sticky top-24 space-y-5 rounded-3xl border border-linen bg-white p-4 shadow-xs">
            <div className="rounded-2xl bg-surface p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Seller Workspace
              </p>
              <p className="mt-1 font-display text-base font-semibold text-ink">
                {activeStore.name}
              </p>
              <p className="mt-0.5 text-xs text-ink-secondary">
                {activeStore.categoryLabel} · {activeStoreProducts.length} SKUs
              </p>
            </div>

            <nav aria-label="Seller sidebar navigation" className="space-y-1">
              {SELLER_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors",
                      active
                        ? "bg-pine text-white shadow-xs"
                        : "text-ink-secondary hover:bg-surface hover:text-ink",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="border-t border-linen pt-4">
              <p className="px-2 text-[11px] leading-relaxed text-ink-muted">
                Demo seller tools persist changes locally in your browser.
                Public catalog data remains safe.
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
