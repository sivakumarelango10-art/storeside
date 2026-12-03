import Image from "next/image";
import Link from "next/link";
import { SHOPPING_CATEGORIES } from "@/data/homepage";
import { SectionHeading } from "@/components/home/section-heading";
import { CategoryJumpTrigger } from "@/components/home/category-jump-trigger";

/** Popular shopping categories section rendered as a Server Component. */
export function CategoriesSection() {
  return (
    <section
      id="categories"
      aria-labelledby="categories-heading"
      className="bg-white py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <SectionHeading
            headingId="categories-heading"
            eyebrow="Popular Categories"
            title="Shop by craft and material"
            description="Every department connects you directly with independent studios working with low-impact, long-lasting materials."
          />
          <Link
            href="/products"
            className="text-sm font-semibold text-pine underline decoration-pine/30 underline-offset-4 transition-colors hover:text-pine-hover"
          >
            View all products
          </Link>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {SHOPPING_CATEGORIES.map((category) => (
            <article
              key={category.id}
              className="group flex items-center gap-4 rounded-2xl border border-linen bg-surface/65 p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#cfc7b8] hover:bg-surface hover:shadow-sm"
            >
              <Link
                href={`/products?category=${category.id}`}
                aria-label={`Browse ${category.name}`}
                className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine"
              >
                <Image
                  src={category.imageSrc}
                  alt={category.imageAlt}
                  fill
                  sizes="96px"
                  className="object-cover transition-transform duration-300 group-hover:scale-105"
                />
              </Link>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                  {category.itemCountLabel}
                </p>
                <h3 className="mt-1 font-display text-lg font-semibold text-ink">
                  <Link
                    href={`/products?category=${category.id}`}
                    className="transition-colors hover:text-pine"
                  >
                    {category.name}
                  </Link>
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
                  {category.tagline}
                </p>
                <CategoryJumpTrigger
                  categoryId={category.id}
                  categoryName={category.name}
                />
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
