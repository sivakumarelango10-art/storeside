import type { Metadata } from "next";
import { AdminActivityClient } from "@/components/admin/admin-activity-client";

export const metadata: Metadata = {
  title: "Admin Activity Logs",
  description: "Demo platform activity logs for StoreSide.",
};

export default function AdminActivityPage() {
  return <AdminActivityClient />;
}
