import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminSubscriptionsClient } from "@/components/admin/admin-subscriptions-client";

export const metadata: Metadata = {
  title: "Admin — Merchant Subscriptions",
  description: "Manage store subscription plans, lifecycle status, and renewal windows.",
};

function AdminPageFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-12 w-64 animate-pulse rounded-xl bg-surface-muted" />
      <div className="mt-6 h-80 animate-pulse rounded-3xl bg-white" />
    </div>
  );
}

export default function AdminSubscriptionsPage() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <AdminSubscriptionsClient />
    </Suspense>
  );
}
