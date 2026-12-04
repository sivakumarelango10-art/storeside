import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminStoreDetailClient } from "@/components/admin/admin-store-detail-client";

export const metadata: Metadata = {
  title: "Admin — Store Detail",
  description: "Inspect store owner, team members, subscriptions, and audit trail.",
};

interface AdminStoreDetailPageProps {
  params: Promise<{ storeId: string }>;
}

async function StoreDetailLoader({ params }: AdminStoreDetailPageProps) {
  const { storeId } = await params;
  return <AdminStoreDetailClient key={storeId} storeId={storeId} />;
}

function AdminPageFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-12 w-64 animate-pulse rounded-xl bg-surface-muted" />
      <div className="mt-6 h-80 animate-pulse rounded-3xl bg-white" />
    </div>
  );
}

export default function AdminStoreDetailPage({
  params,
}: AdminStoreDetailPageProps) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <StoreDetailLoader params={params} />
    </Suspense>
  );
}
