import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium tracking-wide transition-colors",
  {
    variants: {
      variant: {
        eco: "bg-surface-sage text-pine border border-[#d1e2d6]",
        neutral: "bg-surface text-ink-secondary border border-linen",
        solid: "bg-pine text-white",
        warm: "bg-[#f6ede0] text-[#7c4d20] border border-[#ebd9c1]",
      },
    },
    defaultVariants: {
      variant: "eco",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant, className }))} {...props} />
  );
}
