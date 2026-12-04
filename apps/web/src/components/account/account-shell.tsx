"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Heart,
  LayoutDashboard,
  MapPin,
  Package,
  User,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Breadcrumbs, type BreadcrumbItem } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";

const ACCOUNT_NAV_ITEMS = [
  { label: "Overview", href: "/account", icon: LayoutDashboard, exact: true },
  { label: "Orders", href: "/account/orders", icon: Package, exact: false },
  { label: "Profile", href: "/account/profile", icon: User, exact: true },
  {
    label: "Addresses",
    href: "/account/addresses",
    icon: MapPin,
    exact: true,
  },
  { label: "Wishlist", href: "/wishlist", icon: Heart, exact: true },
] as const;

interface AccountShellProps {
  title: string;
  subtitle: string;
  breadcrumbs: readonly BreadcrumbItem[];
  children: React.ReactNode;
}

/** Responsive account layout shell with desktop sidebar and mobile pill navigation. */
export function AccountShell({
  title,
  subtitle,
  breadcrumbs,
  children,
}: AccountShellProps) {
  const pathname = usePathname();

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs items={breadcrumbs} />

      <div className="flex flex-col justify-between gap-4 border-b border-linen pb-6 sm:flex-row sm:items-end">
        <div>
          <Badge variant="warm" className="mb-2.5">
            Demo Customer Account
          </Badge>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            {title}
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">{subtitle}</p>
        </div>

        <Link
          href="/products"
          className="inline-flex h-10 items-center justify-center self-start rounded-full border border-linen bg-white px-5 text-xs font-semibold text-ink transition-colors hover:bg-surface sm:self-auto"
        >
          Continue Shopping
        </Link>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-12">
        {/* Account Navigation */}
        <aside aria-label="Account navigation" className="lg:col-span-3">
          <nav className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:gap-1 lg:overflow-visible lg:rounded-2xl lg:border lg:border-linen lg:bg-white lg:p-3 lg:pb-3">
            {ACCOUNT_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = item.exact
                ? pathname === item.href
                : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-2.5 rounded-full px-4 py-2.5 text-sm font-medium transition-colors lg:w-full lg:rounded-xl",
                    isActive
                      ? "bg-surface-sage font-semibold text-pine"
                      : "border border-linen bg-white text-ink-secondary hover:bg-surface hover:text-ink lg:border-0"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </aside>

        {/* Main Account Content */}
        <div className="min-w-0 lg:col-span-9">{children}</div>
      </div>
    </div>
  );
}
