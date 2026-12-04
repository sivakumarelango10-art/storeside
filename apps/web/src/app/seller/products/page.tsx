import type { Metadata } from "next";
import { SellerProductsClient } from "@/components/seller/seller-products-client";

export const metadata: Metadata = {
  title: "Seller Products",
  description: "Manage demo seller products, pricing, SKUs, and status.",
};

export default function SellerProductsPage() {
  return <SellerProductsClient />;
}
