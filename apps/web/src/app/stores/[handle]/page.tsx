import { Suspense } from "react";
import type { Metadata } from "next";
import { StorefrontStoreClient } from "@/components/stores/storefront-store-client";

interface StorePageProps {
  params: Promise<{ handle: string }>;
}

export async function generateMetadata({
  params,
}: StorePageProps): Promise<Metadata> {
  const { handle } = await params;
  return {
    title: `@${handle.replace(/^@+/, "")}`,
    description: "Explore published goods from an independent StoreSide storefront.",
  };
}

function StoreLoadingFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-36 animate-pulse rounded-3xl bg-surface-muted" />
    </div>
  );
}

async function StoreLoader({ params }: StorePageProps) {
  const { handle } = await params;
  return <StorefrontStoreClient handle={handle} />;
}

export default function StorefrontStorePage({ params }: StorePageProps) {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <Suspense fallback={<StoreLoadingFallback />}>
        <StoreLoader params={params} />
      </Suspense>
    </main>
  );
}
