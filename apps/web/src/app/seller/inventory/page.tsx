import type { Metadata } from "next";
import { SellerInventoryClient } from "@/components/seller/inventory-client";

export const metadata: Metadata = {
  title: "Seller Inventory",
  description:
    "Track low-stock alerts and adjust demo product quantities locally.",
};

export default function SellerInventoryPage() {
  return <SellerInventoryClient />;
}
