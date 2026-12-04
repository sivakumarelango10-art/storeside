import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminUsersClient } from "@/components/admin/admin-users-client";

export const metadata: Metadata = {
  title: "Admin — Platform Users",
  description: "Manage user accounts, status, and platform administrator roles.",
};

function AdminPageFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-12 w-64 animate-pulse rounded-xl bg-surface-muted" />
      <div className="mt-6 h-80 animate-pulse rounded-3xl bg-white" />
    </div>
  );
}

export default function AdminUsersPage() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <AdminUsersClient />
    </Suspense>
  );
}
