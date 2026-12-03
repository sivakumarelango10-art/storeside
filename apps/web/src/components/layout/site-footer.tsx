import Link from "next/link";
import { Globe, Leaf, ShieldCheck } from "lucide-react";
import { FOOTER_COLUMNS } from "@/data/homepage";
import { StoreSideLogo } from "@/components/brand/storeside-logo";

/** Comprehensive multi-column footer for StoreSide storefronts and shoppers. */
export function SiteFooter() {
  return (
    <footer
      id="footer"
      className="mt-auto border-t border-linen bg-[#18241d] text-[#e8ece8]"
    >
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <StoreSideLogo variant="light" showTagline />
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-[#b9c5bc]">
              StoreSide empowers independent makers and local boutiques to run
              warm, transparent storefronts while giving shoppers one serene
              place to discover planet-kind goods.
            </p>

            <div className="mt-6 flex flex-wrap gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-medium text-[#d3ebd9]">
                <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
                100% Plastic-Free Parcels
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-medium text-[#d3ebd9]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Verified Independent Sellers
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4 lg:col-span-8">
            {FOOTER_COLUMNS.map((column) => (
              <div key={column.heading}>
                <h2 className="text-xs font-semibold tracking-wider text-white uppercase">
                  {column.heading}
                </h2>
                <ul className="mt-4 space-y-2.5">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <Link
                        href={link.href}
                        className="text-sm text-[#b9c5bc] transition-colors hover:text-white focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a8d5b5]"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-white/12 pt-8 text-xs text-[#9eaea2] sm:flex-row sm:items-center">
          <p>
            &copy; 2026 StoreSide Platform. Customer storefront prototype using
            static demonstration data.
          </p>

          <div className="flex flex-wrap items-center gap-5">
            <span className="inline-flex items-center gap-1.5 text-[#c8d4cb]">
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              English (US) · USD ($)
            </span>
            <Link href="/#sustainability" className="hover:text-white">
              Privacy
            </Link>
            <Link href="/products" className="hover:text-white">
              Catalog
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
