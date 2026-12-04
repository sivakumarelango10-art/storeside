import type { Metadata } from "next";
import { Suspense } from "react";
import { SellerProductEditLoader } from "@/components/seller/seller-product-form-client";

export const metadata: Metadata = {
  title: "Edit Product",
  description: "Edit product details, pricing, and stock in your demo store.",
};

async function EditProductParamsResolver({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SellerProductEditLoader productId={id} />;
}

export default function EditSellerProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="h-64 animate-pulse rounded-3xl border border-linen bg-white" />
      }
    >
      <EditProductParamsResolver params={params} />
    </Suspense>
  );
}
