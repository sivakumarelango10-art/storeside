import Link from "next/link";
import { ArrowLeft, Store } from "lucide-react";

/** Graceful StoreSide fallback when an invalid seller slug is requested. */
export default function StoreNotFound() {
  return (
    <main
      id="main-content"
      className="flex flex-1 items-center justify-center bg-white px-4 py-20 sm:px-6 lg:px-8"
    >
      <div className="max-w-md rounded-3xl border border-linen bg-surface/75 p-8 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-surface-sage text-pine">
          <Store className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-5 font-display text-2xl font-semibold text-ink sm:text-3xl">
          Storefront not found
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
          That independent store isn&apos;t listed in the current StoreSide
          directory preview, or the storefront URL may have changed.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link
            href="/stores"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-pine px-6 text-sm font-semibold text-white transition-colors hover:bg-pine-hover"
          >
            Browse All Stores
          </Link>
          <Link
            href="/"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-linen bg-white px-6 text-sm font-semibold text-ink transition-colors hover:bg-surface"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back Home
          </Link>
        </div>
      </div>
    </main>
  );
}
