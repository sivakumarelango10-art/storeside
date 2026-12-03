"use client";

import * as React from "react";
import { Leaf, X } from "lucide-react";
import { DEMO_ANNOUNCEMENT } from "@/data/homepage";

/** Dismissible top announcement strip highlighting eco-shipping and maker terms. */
export function AnnouncementBar() {
  const [dismissed, setDismissed] = React.useState(false);

  if (dismissed) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label="Platform announcement"
      className="relative bg-pine text-white"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 text-xs sm:px-6 lg:px-8">
        <div className="flex flex-1 flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center sm:text-left">
          <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#dfeee3]">
            <Leaf className="h-3 w-3" aria-hidden="true" />
            {DEMO_ANNOUNCEMENT.badge}
          </span>
          <p className="font-medium text-white/95">{DEMO_ANNOUNCEMENT.text}</p>
          <a
            href={DEMO_ANNOUNCEMENT.ctaHref}
            className="font-semibold text-[#d3ebd9] underline decoration-white/40 underline-offset-4 transition-colors hover:text-white hover:decoration-white"
          >
            {DEMO_ANNOUNCEMENT.ctaLabel}
          </a>
        </div>

        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss announcement"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
