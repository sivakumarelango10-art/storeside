import { Suspense } from "react";
import type { Metadata } from "next";
import { StorefrontDirectoryClient } from "@/components/stores/storefront-directory-client";

export const metadata: Metadata = {
  title: "Independent Stores",
  description: "Explore published independent maker storefronts on StoreSide.",
};

export default function StoresDirectoryPage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <Suspense
        fallback={
          <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
            <div className="h-36 animate-pulse rounded-3xl bg-surface-muted" />
          </div>
        }
      >
        <StorefrontDirectoryClient />
      </Suspense>
    </main>
  );
}
