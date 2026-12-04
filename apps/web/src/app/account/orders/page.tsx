import { Suspense } from "react";
import type { Metadata } from "next";
import { CustomerOrdersClient } from "@/components/orders/customer-orders-client";

export const metadata: Metadata = {
  title: "My Orders",
  description: "View your StoreSide order history, delivery status, and demo refunds.",
};

function OrdersFallback() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-64 animate-pulse rounded-3xl bg-surface-muted" />
    </div>
  );
}

export default function CustomerOrdersPage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <Suspense fallback={<OrdersFallback />}>
        <CustomerOrdersClient />
      </Suspense>
    </main>
  );
}
