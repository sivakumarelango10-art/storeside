import type { Metadata } from "next";
import { WishlistPageClient } from "@/components/wishlist/wishlist-page-client";

export const metadata: Metadata = {
  title: "Saved Wishlist",
  description:
    "View and manage your saved eco-friendly StoreSide goods and add favorites straight to your shopping cart.",
};

/** Saved wishlist route (/wishlist). */
export default function WishlistPage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <WishlistPageClient />
    </main>
  );
}
