import type { Metadata } from "next";
import { AddressesPageClient } from "@/components/account/addresses-page-client";

export const metadata: Metadata = {
  title: "Saved Addresses",
  description:
    "Add, edit, delete, and manage your StoreSide demonstration delivery addresses.",
};

/** Customer address book route (/account/addresses). */
export default function AccountAddressesPage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <AddressesPageClient />
    </main>
  );
}
