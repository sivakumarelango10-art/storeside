import type { Metadata } from "next";
import { SellerDashboardClient } from "@/components/seller/dashboard-client";

export const metadata: Metadata = {
  title: "Seller Dashboard",
  description:
    "Manage your independent StoreSide storefront, demo orders, inventory, and sample analytics.",
};

export default function SellerDashboardPage() {
  return <SellerDashboardClient />;
}
