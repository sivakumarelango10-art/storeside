"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main
      id="main-content"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-4 py-20 text-center"
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-muted text-amber-warm">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h1 className="mt-5 font-display text-2xl font-semibold text-ink sm:text-3xl">
        Something went wrong
      </h1>
      <p className="mt-2 max-w-md text-sm text-ink-secondary">
        We encountered an unexpected issue while rendering this page. Your
        saved browser demo data has not been cleared.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-pine px-5 text-sm font-medium text-white hover:bg-pine-hover"
        >
          <RotateCcw className="h-4 w-4" />
          Try Again
        </button>
        <Link
          href="/"
          className="inline-flex h-10 items-center rounded-full border border-linen bg-white px-5 text-sm font-medium text-ink hover:bg-surface"
        >
          Return Home
        </Link>
      </div>
    </main>
  );
}
