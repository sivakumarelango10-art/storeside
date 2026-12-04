import type { Metadata } from "next";
import { ProfilePageClient } from "@/components/account/profile-page-client";

export const metadata: Metadata = {
  title: "Customer Profile",
  description:
    "View and edit your StoreSide demonstration customer profile.",
};

/** Customer profile route (/account/profile). */
export default function AccountProfilePage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <ProfilePageClient />
    </main>
  );
}
