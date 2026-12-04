import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminAuditLogsClient } from "@/components/admin/admin-audit-logs-client";

export const metadata: Metadata = {
  title: "Admin — Audit Logs",
  description: "Read-only platform and tenant immutable audit log explorer.",
};

function AdminPageFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-12 w-64 animate-pulse rounded-xl bg-surface-muted" />
      <div className="mt-6 h-80 animate-pulse rounded-3xl bg-white" />
    </div>
  );
}

export default function AdminAuditLogsPage() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <AdminAuditLogsClient />
    </Suspense>
  );
}
