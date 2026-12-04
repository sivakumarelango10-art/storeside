import type { Metadata } from "next";
import { CheckoutPageClient } from "@/components/checkout/checkout-page-client";

export const metadata: Metadata = {
  title: "Checkout",
  description:
    "Review your StoreSide cart summary, enter delivery details, and select a demonstration payment method.",
};

/** Customer checkout route (/checkout). */
export default function CheckoutPage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <CheckoutPageClient />
    </main>
  );
}
