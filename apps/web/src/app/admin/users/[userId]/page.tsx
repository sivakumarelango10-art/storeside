import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminUserDetailClient } from "@/components/admin/admin-user-detail-client";

export const metadata: Metadata = {
  title: "Admin — User Detail",
  description: "Inspect user store memberships and manage account status/role.",
};

interface AdminUserDetailPageProps {
  params: Promise<{ userId: string }>;
}

async function UserDetailLoader({ params }: AdminUserDetailPageProps) {
  const { userId } = await params;
  return <AdminUserDetailClient key={userId} userId={userId} />;
}

function AdminPageFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-12 w-64 animate-pulse rounded-xl bg-surface-muted" />
      <div className="mt-6 h-80 animate-pulse rounded-3xl bg-white" />
    </div>
  );
}

export default function AdminUserDetailPage({
  params,
}: AdminUserDetailPageProps) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <UserDetailLoader params={params} />
    </Suspense>
  );
}
