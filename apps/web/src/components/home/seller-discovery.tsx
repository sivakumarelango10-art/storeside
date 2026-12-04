import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Leaf, MapPin, Store } from "lucide-react";
import { INDEPENDENT_SELLERS } from "@/data/homepage";
import { getStoreSlugByName } from "@/data/stores";
import { SectionHeading } from "@/components/home/section-heading";
import { Badge } from "@/components/ui/badge";

/** Multi-tenant independent seller discovery section rendered as a Server Component. */
export function SellerDiscovery() {
  return (
    <section
      id="sellers"
      aria-labelledby="sellers-heading"
      className="border-y border-linen bg-surface py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <SectionHeading
            headingId="sellers-heading"
            eyebrow="Independent Seller Discovery"
            title="Meet the studios behind every StoreSide storefront"
            description="Each merchant runs an independent storefront powered by StoreSide—preserving their own brand voice, craft story, and direct relationship with customers."
          />
          <div className="flex flex-wrap items-center gap-3 self-start lg:self-auto">
            <Badge variant="eco">
              <Store className="h-3.5 w-3.5" aria-hidden="true" />
              Multi-Tenant Maker Network
            </Badge>
            <Link
              href="/stores"
              className="inline-flex items-center gap-1 text-sm font-semibold text-pine underline decoration-pine/30 underline-offset-4 transition-colors hover:text-pine-hover"
            >
              Discover all stores
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
          {INDEPENDENT_SELLERS.map((seller) => {
            const storeSlug = getStoreSlugByName(seller.name);
            const storeHref = storeSlug
              ? `/store/${storeSlug}`
              : `/products?q=${encodeURIComponent(seller.name)}`;

            return (
              <article
                key={seller.id}
                className="group flex flex-col justify-between gap-5 rounded-3xl border border-linen bg-white p-6 transition-all duration-200 hover:border-[#cfc7b8] hover:shadow-sm sm:flex-row sm:items-center"
              >
                <Link
                  href={storeHref}
                  aria-label={`Visit ${seller.name} storefront`}
                  className="relative h-44 w-full shrink-0 overflow-hidden rounded-2xl bg-surface-muted sm:h-40 sm:w-40"
                >
                  <Image
                    src={seller.featuredProductImage}
                    alt={seller.featuredProductAlt}
                    fill
                    sizes="(max-width: 640px) 100vw, 160px"
                    className="object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                </Link>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs text-ink-muted">
                      {seller.handle} · {seller.foundedYear}
                    </span>
                    <span className="text-xs font-medium text-pine">
                      {seller.activeListingsLabel}
                    </span>
                  </div>

                  <h3 className="mt-1.5 font-display text-2xl font-semibold text-ink">
                    <Link
                      href={storeHref}
                      className="transition-colors hover:text-pine"
                    >
                      {seller.name}
                    </Link>
                  </h3>

                  <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
                    <MapPin
                      className="h-3.5 w-3.5 text-pine"
                      aria-hidden="true"
                    />
                    {seller.location} · {seller.specialty}
                  </p>

                  <p className="mt-3 text-sm leading-relaxed text-ink-secondary">
                    {seller.story}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-linen pt-3.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-pine">
                      <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
                      {seller.ecoPledge}
                    </span>
                    <Link
                      href={storeHref}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-ink transition-colors hover:text-pine"
                    >
                      Visit Storefront
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Maker Onboarding Callout */}
        <div className="mt-10 flex flex-col items-start justify-between gap-6 rounded-3xl border border-[#cfe0d4] bg-surface-sage p-7 sm:p-9 lg:flex-row lg:items-center">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-[0.14em] text-pine uppercase">
              For Independent Makers & Local Brands
            </p>
            <h3 className="mt-1.5 font-display text-2xl font-semibold text-ink sm:text-3xl">
              Launch your own eco-minded storefront on StoreSide
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-secondary sm:text-base">
              Keep your custom domain, manage inventory cleanly, and connect
              with conscious shoppers without sacrificing margin or brand warmth.
            </p>
          </div>
          <Link
            href="/stores"
            className="inline-flex h-12 shrink-0 items-center gap-2 rounded-full bg-pine px-7 text-sm font-semibold text-white transition-colors hover:bg-pine-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
          >
            Discover Stores
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
