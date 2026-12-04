import Image from "next/image";
import { Check, Leaf } from "lucide-react";
import { ECO_PILLARS } from "@/data/homepage";
import { Badge } from "@/components/ui/badge";

/** Eco-friendly shopping promotion highlighting StoreSide's packaging and provenance commitments. */
export function EcoPromotion() {
  return (
    <section
      id="sustainability"
      aria-labelledby="sustainability-heading"
      className="bg-white py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-10 overflow-hidden rounded-3xl border border-linen bg-surface p-6 sm:p-10 lg:grid-cols-12 lg:gap-12 lg:p-12">
          <div className="lg:col-span-6">
            <div className="relative overflow-hidden rounded-2xl border border-linen bg-surface-muted">
              <Image
                src="/images/eco-atelier.jpg"
                alt="Unbleached kraft parcel tied with natural cotton twine, dried sage, and reusable linen dust bags"
                width={1200}
                height={896}
                sizes="(max-width: 1024px) 100vw, 45vw"
                className="aspect-[4/3] w-full object-cover"
              />
            </div>
          </div>

          <div className="lg:col-span-6">
            <Badge variant="eco">
              <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
              Planet-Kind Commerce Standard
            </Badge>

            <h2
              id="sustainability-heading"
              className="mt-4 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl"
            >
              Every StoreSide parcel arrives without single-use plastic.
            </h2>

            <p className="mt-4 text-base leading-relaxed text-ink-secondary">
              Sustainability on StoreSide isn&apos;t an optional checkout
              add-on. Every participating independent store commits to verifiable
              materials, repair-friendly craft, and compostable fulfillment.
            </p>

            <div className="mt-8 space-y-5">
              {ECO_PILLARS.map((pillar) => (
                <div
                  key={pillar.id}
                  className="flex items-start gap-4 rounded-2xl border border-linen bg-white p-4"
                >
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-sage text-pine">
                    <Check className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-ink">
                        {pillar.title}
                      </h3>
                      <span className="rounded-full bg-surface-sage px-2.5 py-0.5 font-mono text-[11px] font-semibold text-pine">
                        {pillar.metric}
                      </span>
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
                      {pillar.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
