import type { Metadata } from "next";
import { AdminProductsClient } from "@/components/admin/admin-products-client";

export const metadata: Metadata = {
  title: "Admin Products",
  description:
    "Platform-wide product catalog and demo moderation controls for StoreSide.",
};

export default function AdminProductsPage() {
  return <AdminProductsClient />;
}
