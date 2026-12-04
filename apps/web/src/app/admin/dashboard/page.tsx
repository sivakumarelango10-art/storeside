import type { Metadata } from "next";
import { AdminDashboardClient } from "@/components/admin/admin-dashboard-client";

export const metadata: Metadata = {
  title: "Admin Overview",
  description:
    "Frontend demo platform administration overview for StoreSide.",
};

export default function AdminDashboardPage() {
  return <AdminDashboardClient />;
}
