import type { Metadata } from "next";
import { AccountDashboardClient } from "@/components/account/account-dashboard-client";

export const metadata: Metadata = {
  title: "Customer Account",
  description:
    "View your StoreSide demo profile, recent demo orders, wishlist shortcut, and saved addresses.",
};

/** Customer account dashboard route (/account). */
export default function AccountPage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <AccountDashboardClient />
    </main>
  );
}
