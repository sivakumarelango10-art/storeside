import type { Metadata } from "next";
import { SellerSettingsClient } from "@/components/seller/seller-settings-client";

export const metadata: Metadata = {
  title: "Store Settings",
  description:
    "Edit your demo StoreSide store profile, media previews, and policies.",
};

export default function SellerSettingsPage() {
  return <SellerSettingsClient />;
}
