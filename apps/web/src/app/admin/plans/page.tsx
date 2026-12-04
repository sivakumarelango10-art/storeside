import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminPlansClient } from "@/components/admin/admin-plans-client";

export const metadata: Metadata = {
  title: "Admin — SaaS Plans",
  description: "Manage platform subscription plans and store entitlements.",
};

function AdminPageFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-12 w-64 animate-pulse rounded-xl bg-surface-muted" />
      <div className="mt-6 h-80 animate-pulse rounded-3xl bg-white" />
    </div>
  );
}

export default function AdminPlansPage() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <AdminPlansClient />
    </Suspense>
  );
}
