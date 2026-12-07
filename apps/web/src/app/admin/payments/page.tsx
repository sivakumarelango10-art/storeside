import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminPaymentsClient } from "@/components/admin/admin-payments-client";

export const metadata: Metadata = {
  title: "Admin — Payments & Outbox Recovery",
  description:
    "Monitor stuck payments, transactional outbox queues, and recoverable webhooks.",
};

function AdminPaymentsFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-12 w-72 animate-pulse rounded-xl bg-surface-muted" />
      <div className="mt-6 h-80 animate-pulse rounded-3xl bg-white" />
    </div>
  );
}

export default function AdminPaymentsPage() {
  return (
    <Suspense fallback={<AdminPaymentsFallback />}>
      <AdminPaymentsClient />
    </Suspense>
  );
}
