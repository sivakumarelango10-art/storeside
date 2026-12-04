import { Suspense } from "react";
import type { Metadata } from "next";
import { SellerDashboardClient } from "@/components/dashboard/seller-dashboard-client";

export const metadata: Metadata = {
  title: "Seller Studio",
  description:
    "Manage your StoreSide storefront products, variants, inventory, and images.",
};

function DashboardFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-12 w-64 animate-pulse rounded-xl bg-surface-muted" />
      <div className="mt-6 h-64 animate-pulse rounded-3xl bg-surface" />
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <SellerDashboardClient />
    </Suspense>
  );
}
