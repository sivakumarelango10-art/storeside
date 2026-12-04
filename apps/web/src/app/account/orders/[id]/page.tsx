import { Suspense } from "react";
import type { Metadata } from "next";
import { OrderDetailClient } from "@/components/account/order-detail-client";

export const metadata: Metadata = {
  title: "Demo Order Details",
  description:
    "Inspect items, delivery address, and totals for a StoreSide demo order.",
};

async function OrderDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <OrderDetailClient orderId={decodeURIComponent(id)} />;
}

/** Demo order detail route (/account/orders/[id]) wrapped in Suspense for Cache Components. */
export default function AccountOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <Suspense
        fallback={
          <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
            <div className="h-72 animate-pulse rounded-3xl border border-linen bg-surface" />
          </div>
        }
      >
        <OrderDetailContent params={params} />
      </Suspense>
    </main>
  );
}
