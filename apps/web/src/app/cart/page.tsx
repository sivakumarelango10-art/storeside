import type { Metadata } from "next";
import { CartPageClient } from "@/components/cart/cart-page-client";

export const metadata: Metadata = {
  title: "Shopping Cart",
  description:
    "Review items in your StoreSide shopping cart, adjust quantities, and preview your plastic-free order summary.",
};

/** Shopping cart route (/cart). */
export default function CartPage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <CartPageClient />
    </main>
  );
}
