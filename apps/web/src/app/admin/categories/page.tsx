import type { Metadata } from "next";
import { AdminCategoriesClient } from "@/components/admin/admin-categories-client";

export const metadata: Metadata = {
  title: "Admin Categories",
  description: "Demo marketplace category management for StoreSide.",
};

export default function AdminCategoriesPage() {
  return <AdminCategoriesClient />;
}
