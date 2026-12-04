import type { Metadata } from "next";
import { Suspense } from "react";
import { SellerProvider } from "@/components/providers/seller-provider";
import { SellerShell } from "@/components/seller/seller-shell";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

function SellerShellFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-64 animate-pulse rounded-3xl border border-linen bg-white" />
    </div>
  );
}

export default function SellerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<SellerShellFallback />}>
      <SellerProvider>
        <SellerShell>{children}</SellerShell>
      </SellerProvider>
    </Suspense>
  );
}
