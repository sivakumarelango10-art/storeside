import type { Metadata } from "next";
import { AdminSettingsClient } from "@/components/admin/admin-settings-client";

export const metadata: Metadata = {
  title: "Admin Settings",
  description: "Demo platform settings configuration for StoreSide.",
};

export default function AdminSettingsPage() {
  return <AdminSettingsClient />;
}
