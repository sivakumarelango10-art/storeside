import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminOrderDetailLoader } from "@/components/admin/admin-order-detail-client";

export const metadata: Metadata = {
  title: "Admin Order Details",
  description: "Inspect cross-seller demo order details on StoreSide.",
};

async function AdminOrderParamsResolver({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AdminOrderDetailLoader orderReference={id} />;
}

export default function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="h-64 animate-pulse rounded-3xl border border-zinc-200 bg-white" />
      }
    >
      <AdminOrderParamsResolver params={params} />
    </Suspense>
  );
}
