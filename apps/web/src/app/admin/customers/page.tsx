import type { Metadata } from "next";
import { AdminCustomersClient } from "@/components/admin/admin-customers-client";

export const metadata: Metadata = {
  title: "Admin Customers",
  description: "Demo customer directory derived from StoreSide demo records.",
};

export default function AdminCustomersPage() {
  return <AdminCustomersClient />;
}
