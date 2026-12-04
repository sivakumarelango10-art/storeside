import type { Metadata } from "next";
import { OrderSuccessClient } from "@/components/checkout/order-success-client";

export const metadata: Metadata = {
  title: "Demo Order Confirmation",
  description:
    "View your StoreSide frontend demonstration order summary, delivery address, and payment method selection.",
};

/** Demo order confirmation route (/order-success). */
export default function OrderSuccessPage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <OrderSuccessClient />
    </main>
  );
}
