import type { Metadata } from "next";
import { AdminSellersClient } from "@/components/admin/admin-sellers-client";

export const metadata: Metadata = {
  title: "Admin Sellers",
  description: "Demo seller directory and storefront controls for StoreSide.",
};

export default function AdminSellersPage() {
  return <AdminSellersClient />;
}
