import { Suspense } from "react";
import type { Metadata } from "next";
import { CheckoutPageClient } from "@/components/checkout/checkout-page-client";

export const metadata: Metadata = {
  title: "Checkout",
  description:
    "Verify delivery address, shipping totals, and place your StoreSide demo order.",
};

function CheckoutFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-64 animate-pulse rounded-3xl bg-surface-muted" />
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <Suspense fallback={<CheckoutFallback />}>
        <CheckoutPageClient />
      </Suspense>
    </main>
  );
}
