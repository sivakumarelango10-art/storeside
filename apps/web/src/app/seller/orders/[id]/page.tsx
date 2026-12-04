import type { Metadata } from "next";
import { Suspense } from "react";
import { SellerOrderDetailLoader } from "@/components/seller/seller-order-detail-client";

export const metadata: Metadata = {
  title: "Order Details",
  description: "Inspect seller line items and update demo fulfillment status.",
};

async function OrderDetailParamsResolver({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SellerOrderDetailLoader orderReference={id} />;
}

export default function SellerOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="h-64 animate-pulse rounded-3xl border border-linen bg-white" />
      }
    >
      <OrderDetailParamsResolver params={params} />
    </Suspense>
  );
}
