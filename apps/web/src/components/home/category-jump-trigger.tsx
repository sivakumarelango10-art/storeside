import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { CategorySlug } from "@/types/catalog";

interface CategoryJumpTriggerProps {
  categoryId: Exclude<CategorySlug, "all">;
  categoryName: string;
}

/** Link trigger navigating directly to the filtered /products catalog route. */
export function CategoryJumpTrigger({
  categoryId,
  categoryName,
}: CategoryJumpTriggerProps) {
  return (
    <Link
      href={`/products?category=${categoryId}`}
      aria-label={`Browse ${categoryName} products`}
      className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-pine transition-colors hover:text-pine-hover focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine"
    >
      Browse category
      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
    </Link>
  );
}
