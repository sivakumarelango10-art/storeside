import type { Metadata } from "next";
import { AccountPageClient } from "@/components/account/account-page-client";

export const metadata: Metadata = {
  title: "My Account",
  description:
    "View and update your StoreSide account profile, invitations, and store memberships.",
};

export default function AccountPage() {
  return <AccountPageClient />;
}
