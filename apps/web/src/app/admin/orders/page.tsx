import type { Metadata } from "next";
import { AdminOrdersClient } from "@/components/admin/admin-orders-client";

export const metadata: Metadata = {
  title: "Admin Orders",
  description: "Cross-seller demo order directory for StoreSide.",
};

export default function AdminOrdersPage() {
  return <AdminOrdersClient />;
}
