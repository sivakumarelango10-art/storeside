import Link from "next/link";
import { Info, Leaf } from "lucide-react";
import { Badge } from "@/components/ui/badge";

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footerText: string;
  footerLinkLabel: string;
  footerLinkHref: string;
}

/** Shared accessible card shell for StoreSide frontend authentication demonstration screens. */
export function AuthShell({
  title,
  subtitle,
  children,
  footerText,
  footerLinkLabel,
  footerLinkHref,
}: AuthShellProps) {
  return (
    <main
      id="main-content"
      className="flex flex-1 items-center justify-center bg-gradient-to-b from-surface via-white to-white px-4 py-12 sm:px-6 lg:px-8"
    >
      <div className="w-full max-w-md rounded-3xl border border-linen bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant="eco">
            <Leaf className="h-3 w-3" aria-hidden="true" />
            StoreSide Customer
          </Badge>
          <Badge variant="warm">Frontend UI Preview</Badge>
        </div>

        <h1 className="mt-4 font-display text-3xl font-semibold tracking-tight text-ink">
          {title}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
          {subtitle}
        </p>

        <div className="mt-4 flex items-start gap-2 rounded-2xl border border-[#ebd9c1] bg-[#faf3e8]/75 p-3 text-xs leading-relaxed text-[#6b4219]">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Demonstration UI only. No passwords or tokens are stored, and real
            authentication is not yet connected.
          </p>
        </div>

        <div className="mt-6">{children}</div>

        <p className="mt-6 border-t border-linen pt-5 text-center text-sm text-ink-secondary">
          {footerText}{" "}
          <Link
            href={footerLinkHref}
            className="font-semibold text-pine underline decoration-pine/30 underline-offset-4 hover:text-pine-hover"
          >
            {footerLinkLabel}
          </Link>
        </p>
      </div>
    </main>
  );
}
