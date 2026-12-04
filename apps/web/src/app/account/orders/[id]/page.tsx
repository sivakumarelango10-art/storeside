import { Suspense } from "react";
import type { Metadata } from "next";
import { CustomerOrderDetailClient } from "@/components/orders/customer-order-detail-client";

export const metadata: Metadata = {
  title: "Order Details",
  description: "Inspect StoreSide order items, fulfillment timeline, and refund status.",
};

interface OrderDetailPageProps {
  params: Promise<{ id: string }>;
}

async function OrderDetailLoader({ params }: OrderDetailPageProps) {
  const { id } = await params;
  return <CustomerOrderDetailClient key={id} orderId={id} />;
}

export default function CustomerOrderDetailPage({
  params,
}: OrderDetailPageProps) {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <Suspense
        fallback={
          <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
            <div className="h-72 animate-pulse rounded-3xl bg-surface-muted" />
          </div>
        }
      >
        <OrderDetailLoader params={params} />
      </Suspense>
    </main>
  );
}
