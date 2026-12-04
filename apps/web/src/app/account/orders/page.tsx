import type { Metadata } from "next";
import { OrdersListClient } from "@/components/account/orders-list-client";

export const metadata: Metadata = {
  title: "Demo Order History",
  description:
    "View your simulated StoreSide demo orders, items purchased, and payment selections.",
};

/** Customer demo order history route (/account/orders). */
export default function AccountOrdersPage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <OrdersListClient />
    </main>
  );
}
