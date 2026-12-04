import type { Metadata } from "next";
import { SellerOrdersClient } from "@/components/seller/seller-orders-client";

export const metadata: Metadata = {
  title: "Seller Orders",
  description: "Review and manage demo orders scoped to your StoreSide store.",
};

export default function SellerOrdersPage() {
  return <SellerOrdersClient />;
}
