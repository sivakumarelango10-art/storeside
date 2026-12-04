import Link from "next/link";
import { Leaf, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";

interface AuthFormShellProps {
  badgeText: string;
  title: string;
  subtitle: string;
  footerPrompt: string;
  footerLinkLabel: string;
  footerLinkHref: string;
  children: React.ReactNode;
}

/** Shared warm StoreSide card layout for login and registration pages. */
export function AuthFormShell({
  badgeText,
  title,
  subtitle,
  footerPrompt,
  footerLinkLabel,
  footerLinkHref,
  children,
}: AuthFormShellProps) {
  return (
    <main
      id="main-content"
      className="flex flex-1 items-center justify-center bg-gradient-to-b from-surface via-white to-white px-4 py-12 sm:px-6 lg:px-8"
    >
      <div className="w-full max-w-md">
        <div className="rounded-3xl border border-linen bg-white p-7 shadow-sm sm:p-9">
          <Badge variant="eco" className="mb-4">
            <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
            {badgeText}
          </Badge>

          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            {title}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
            {subtitle}
          </p>

          <div className="mt-6">{children}</div>

          <div className="mt-6 border-t border-linen pt-5 text-center text-sm text-ink-secondary">
            {footerPrompt}{" "}
            <Link
              href={footerLinkHref}
              className="font-semibold text-pine underline decoration-pine/30 underline-offset-4 hover:text-pine-hover"
            >
              {footerLinkLabel}
            </Link>
          </div>
        </div>

        <p className="mt-4 flex items-center justify-center gap-2 text-xs text-ink-muted">
          <ShieldCheck className="h-3.5 w-3.5 text-pine" aria-hidden="true" />
          Protected by Supabase Auth &amp; StoreSide backend verification
        </p>
      </div>
    </main>
  );
}
