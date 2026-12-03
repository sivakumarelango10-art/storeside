"use client";

import { ArrowUpRight } from "lucide-react";
import type { CategorySlug } from "@/data/homepage";
import { useStorefrontPreview } from "@/components/home/storefront-preview-provider";

interface CategoryJumpTriggerProps {
  categoryId: Exclude<CategorySlug, "all">;
  categoryName: string;
}

/** Interactive trigger that selects a category filter and scrolls to Featured Products. */
export function CategoryJumpTrigger({
  categoryId,
  categoryName,
}: CategoryJumpTriggerProps) {
  const { setSelectedCategory, setSearchQuery } = useStorefrontPreview();

  const handleSelect = () => {
    setSearchQuery("");
    setSelectedCategory(categoryId);
    const el = document.getElementById("featured-products");
    el?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <button
      type="button"
      onClick={handleSelect}
      aria-label={`Filter featured products by ${categoryName}`}
      className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-pine transition-colors hover:text-pine-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine cursor-pointer"
    >
      Browse category
      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}
