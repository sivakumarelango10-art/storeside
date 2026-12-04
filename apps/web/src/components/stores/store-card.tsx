import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Leaf, MapPin, Package, Sparkles } from "lucide-react";
import type { DemoStore } from "@/types/store";
import { Badge } from "@/components/ui/badge";

/** Reusable public seller directory card linking to /store/[slug]. */
export function StoreCard({ store }: { store: DemoStore }) {
  const productCount = store.productIds.length;

  return (
    <article className="group flex flex-col overflow-hidden rounded-3xl border border-linen bg-white transition-all duration-200 hover:-translate-y-0.5 hover:border-[#cfc7b8] hover:shadow-md">
      {/* Banner + Logo */}
      <div className="relative h-44 overflow-hidden bg-surface-muted">
        <Link
          href={`/store/${store.slug}`}
          aria-label={`Visit ${store.name} storefront`}
          className="block h-full w-full"
        >
          <Image
            src={store.banner}
            alt={store.bannerAlt}
            fill
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
            className="object-cover transition-transform duration-500 group-hover:scale-[1.04]"
          />
        </Link>

        <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-1.5">
          {store.featured ? (
            <Badge variant="solid" className="shadow-xs">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Featured Seller
            </Badge>
          ) : null}
          <Badge variant="neutral" className="bg-white/92 backdrop-blur-xs">
            {store.categoryLabel}
          </Badge>
        </div>
      </div>

      <div className="relative flex flex-1 flex-col justify-between p-6">
        <div>
          <div className="flex items-start gap-3.5">
            <div className="relative -mt-12 h-16 w-16 shrink-0 overflow-hidden rounded-2xl border-2 border-white bg-surface-muted shadow-md">
              <Image
                src={store.logo}
                alt={store.logoAlt}
                fill
                sizes="64px"
                className="object-cover"
              />
            </div>

            <div className="min-w-0 flex-1 pt-0.5">
              <p className="font-mono text-xs text-ink-muted">
                {store.handle} · {store.foundedYear}
              </p>
              <h2 className="truncate font-display text-xl font-semibold text-ink">
                <Link
                  href={`/store/${store.slug}`}
                  className="transition-colors hover:text-pine"
                >
                  {store.name}
                </Link>
              </h2>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-pine" aria-hidden="true" />
              {store.location}
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-ink">
              <Package className="h-3.5 w-3.5 text-pine" aria-hidden="true" />
              {productCount} {productCount === 1 ? "product" : "products"}
            </span>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-ink-secondary">
            {store.description}
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-linen pt-4">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-pine">
            <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
            {store.ecoPledge}
          </span>

          <Link
            href={`/store/${store.slug}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-ink transition-colors hover:text-pine"
          >
            Visit Storefront
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
}
