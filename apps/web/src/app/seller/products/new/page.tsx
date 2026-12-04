import type { Metadata } from "next";
import { SellerProductFormClient } from "@/components/seller/seller-product-form-client";

export const metadata: Metadata = {
  title: "Add Product",
  description: "Create a new demo product listing in your StoreSide store.",
};

export default function NewSellerProductPage() {
  return <SellerProductFormClient mode="create" />;
}
