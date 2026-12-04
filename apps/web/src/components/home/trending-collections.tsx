import Image from "next/image";
import { Sparkles } from "lucide-react";
import { TRENDING_COLLECTIONS } from "@/data/homepage";
import { SectionHeading } from "@/components/home/section-heading";
import { CategoryJumpTrigger } from "@/components/home/category-jump-trigger";
import { Badge } from "@/components/ui/badge";

/** Curated editorial trending collections section rendered as a Server Component. */
export function TrendingCollections() {
  return (
    <section
      id="collections"
      aria-labelledby="collections-heading"
      className="bg-white py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading
          headingId="collections-heading"
          eyebrow="Trending Collections"
          title="Seasonal edits shaped around calm daily rituals"
          description="Thoughtfully paired objects gathered across independent workshops—built to replace disposable habits with lasting craft."
        />

        <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {TRENDING_COLLECTIONS.map((collection, index) => (
            <article
              key={collection.id}
              className="group flex flex-col overflow-hidden rounded-3xl border border-linen bg-surface/50 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#cfc7b8] hover:shadow-md"
            >
              <div className="relative aspect-[4/3] overflow-hidden bg-surface-muted">
                <Image
                  src={collection.imageSrc}
                  alt={collection.imageAlt}
                  fill
                  sizes="(max-width: 1024px) 100vw, 33vw"
                  className="object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                />
                <div className="absolute top-3 left-3">
                  <Badge
                    variant="neutral"
                    className="bg-white/92 backdrop-blur-xs"
                  >
                    <Sparkles
                      className="h-3 w-3 text-pine"
                      aria-hidden="true"
                    />
                    Edit 0{index + 1}
                  </Badge>
                </div>
              </div>

              <div className="flex flex-1 flex-col justify-between p-6">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink-muted">
                    <span>{collection.curatedCount}</span>
                    <span className="text-pine">{collection.ecoHighlight}</span>
                  </div>
                  <h3 className="mt-2 font-display text-2xl font-semibold text-ink">
                    {collection.title}
                  </h3>
                  <p className="mt-1 text-xs font-semibold tracking-wide text-pine uppercase">
                    {collection.subtitle}
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-ink-secondary">
                    {collection.description}
                  </p>
                </div>

                <div className="mt-4 border-t border-linen pt-3">
                  <CategoryJumpTrigger
                    categoryId={collection.filterCategory}
                    categoryName={collection.title}
                  />
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
