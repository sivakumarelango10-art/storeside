import Link from "next/link";
import { cn } from "@/lib/utils";

interface StoreSideLogoProps {
  className?: string;
  variant?: "dark" | "light";
  showTagline?: boolean;
  hideTaglineOnMobile?: boolean;
}

/** Original StoreSide botanical-storefront emblem and wordmark. */
export function StoreSideLogo({
  className,
  variant = "dark",
  showTagline = false,
  hideTaglineOnMobile = false,
}: StoreSideLogoProps) {
  const isLight = variant === "light";

  return (
    <Link
      href="/"
      aria-label="StoreSide Home"
      className={cn(
        "group inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2",
        className
      )}
    >
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-[1.03]",
          isLight ? "bg-white/15 border border-white/20" : "bg-pine"
        )}
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4.5 9.5C4.5 6.73858 6.73858 4.5 9.5 4.5H14.5C17.2614 4.5 19.5 6.73858 19.5 9.5V18C19.5 18.8284 18.8284 19.5 18 19.5H6C5.17157 19.5 4.5 18.8284 4.5 18V9.5Z"
            stroke="#FAF8F4"
            strokeWidth="1.7"
          />
          <path
            d="M4.5 9.5H19.5"
            stroke="#FAF8F4"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M8.5 15.2C8.5 12.4 10.9 10.6 14.8 10.6C14.8 14.4 12.6 16.4 9.5 16.4"
            stroke="#C8E3D0"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      </span>
      <span className="flex flex-col leading-none">
        <span
          className={cn(
            "font-display text-xl font-semibold tracking-tight",
            isLight ? "text-white" : "text-ink"
          )}
        >
          StoreSide
        </span>
        {showTagline ? (
          <span
            className={cn(
              "mt-0.5 text-[11px] font-medium tracking-wide",
              hideTaglineOnMobile && "hidden sm:block",
              isLight ? "text-white/75" : "text-ink-muted"
            )}
          >
            Independent Commerce
          </span>
        ) : null}
      </span>
    </Link>
  );
}
