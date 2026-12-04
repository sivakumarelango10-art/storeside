import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Leaf, ShieldCheck, Store } from "lucide-react";
import { Badge } from "@/components/ui/badge";

/** Editorial hero section showcasing StoreSide's independent, eco-friendly marketplace. */
export function HeroSection() {
  return (
    <section
      aria-labelledby="hero-heading"
      className="relative overflow-hidden bg-gradient-to-b from-surface via-white to-white"
    >
      <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-20">
        <div className="lg:col-span-6">
          <Badge variant="eco" className="mb-5">
            <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
            Curated Independent Storefronts
          </Badge>

          <h1
            id="hero-heading"
            className="font-display text-4xl font-semibold tracking-tight text-ink sm:text-5xl lg:text-[3.35rem] lg:leading-[1.08]"
          >
            Thoughtfully made goods from independent stores you&apos;ll love.
          </h1>

          <p className="mt-5 max-w-xl text-base leading-relaxed text-ink-secondary sm:text-lg">
            StoreSide gathers small-batch ceramicists, textile weavers, and
            botanical makers in one calm marketplace—every parcel shipped
            plastic-free directly from the studio that made it.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/products"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-pine px-7 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-pine-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
            >
              Explore All Goods
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <a
              href="#sellers"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-linen bg-white px-7 text-sm font-semibold text-ink transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
            >
              Meet Independent Sellers
            </a>
          </div>

          <dl className="mt-10 grid grid-cols-3 gap-4 border-t border-linen pt-7 sm:max-w-lg">
            <div>
              <dt className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                <Store className="h-3.5 w-3.5 text-pine" aria-hidden="true" />
                Verified Stores
              </dt>
              <dd className="mt-1 font-display text-xl font-semibold text-ink sm:text-2xl">
                340+
              </dd>
            </div>
            <div>
              <dt className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                <Leaf className="h-3.5 w-3.5 text-pine" aria-hidden="true" />
                Plastic-Free
              </dt>
              <dd className="mt-1 font-display text-xl font-semibold text-ink sm:text-2xl">
                100%
              </dd>
            </div>
            <div>
              <dt className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                <ShieldCheck
                  className="h-3.5 w-3.5 text-pine"
                  aria-hidden="true"
                />
                Direct-to-Maker
              </dt>
              <dd className="mt-1 font-display text-xl font-semibold text-ink sm:text-2xl">
                92%
              </dd>
            </div>
          </dl>
        </div>

        <div className="relative lg:col-span-6">
          <div className="relative overflow-hidden rounded-3xl border border-linen bg-surface-muted shadow-sm">
            <Image
              src="/images/hero-showcase.jpg"
              alt="Sunlit limestone studio table displaying handcrafted ceramic vase, olive linen tote, amber botanical serum, and walnut bowl"
              width={1200}
              height={896}
              priority
              sizes="(max-width: 1024px) 100vw, 50vw"
              className="aspect-[4/3] w-full object-cover"
            />
          </div>

          {/* Floating studio spotlight card */}
          <div className="mt-4 rounded-2xl border border-linen bg-white/95 p-4 shadow-md backdrop-blur-sm sm:absolute sm:right-5 sm:bottom-5 sm:mt-0 sm:max-w-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-pine uppercase">
                  Maker Spotlight · Preview
                </p>
                <p className="mt-0.5 font-display text-base font-semibold text-ink">
                  Spring Atelier Edit
                </p>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                  Small-batch ceramics, undyed linen, and cold-pressed skin oils
                  from four verified studios.
                </p>
              </div>
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-sage text-pine">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
