import Link from "next/link";

export default function RootNotFound() {
  return (
    <main
      id="main-content"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-4 py-20 text-center"
    >
      <p className="font-mono text-xs font-semibold uppercase tracking-widest text-pine">
        404 · Page Not Found
      </p>
      <h1 className="mt-2 font-display text-3xl font-semibold text-ink sm:text-4xl">
        We couldn&apos;t find that page
      </h1>
      <p className="mt-3 max-w-md text-sm text-ink-secondary">
        The link may be outdated or moved. Explore independent storefronts or
        browse the full StoreSide catalog below.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/products"
          className="inline-flex h-10 items-center rounded-full bg-pine px-5 text-sm font-medium text-white hover:bg-pine-hover"
        >
          Browse Products
        </Link>
        <Link
          href="/#sellers"
          className="inline-flex h-10 items-center rounded-full border border-linen bg-white px-5 text-sm font-medium text-ink hover:bg-surface"
        >
          Discover Stores
        </Link>
        <Link
          href="/"
          className="inline-flex h-10 items-center rounded-full border border-linen bg-surface px-5 text-sm font-medium text-ink hover:bg-surface-muted"
        >
          Homepage
        </Link>
      </div>
    </main>
  );
}
