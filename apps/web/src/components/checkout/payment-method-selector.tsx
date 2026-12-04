"use client";

import { Banknote, CreditCard, Info, Smartphone } from "lucide-react";
import { PAYMENT_METHOD_OPTIONS } from "@/lib/checkout";
import type { PaymentMethodId } from "@/types/checkout";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

interface PaymentMethodSelectorProps {
  selectedMethod: PaymentMethodId;
  error?: string;
  disabled?: boolean;
  onChange: (method: PaymentMethodId) => void;
}

function PaymentIcon({ id }: { id: PaymentMethodId }) {
  switch (id) {
    case "upi":
      return <Smartphone className="h-4 w-4 text-pine" aria-hidden="true" />;
    case "cod":
      return <Banknote className="h-4 w-4 text-pine" aria-hidden="true" />;
    case "card":
      return <CreditCard className="h-4 w-4 text-pine" aria-hidden="true" />;
  }
}

/** Frontend-only payment method selector without credential inputs or gateway connections. */
export function PaymentMethodSelector({
  selectedMethod,
  error,
  disabled = false,
  onChange,
}: PaymentMethodSelectorProps) {
  return (
    <fieldset
      disabled={disabled}
      className="rounded-3xl border border-linen bg-white p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <legend className="font-display text-xl font-semibold text-ink">
          Payment Method
        </legend>
        <Badge variant="warm">Demo Selection Only</Badge>
      </div>

      <p className="mt-1.5 text-sm text-ink-secondary">
        Choose how you would prefer to pay once live checkout is integrated.
      </p>

      <div className="mt-5 space-y-3">
        {PAYMENT_METHOD_OPTIONS.map((option) => {
          const checked = selectedMethod === option.id;
          return (
            <label
              key={option.id}
              className={cn(
                "flex cursor-pointer items-start gap-3.5 rounded-2xl border p-4 transition-colors",
                checked
                  ? "border-pine bg-surface-sage/75"
                  : "border-linen bg-surface/40 hover:border-[#cfc7b8] hover:bg-surface",
                disabled && "cursor-not-allowed opacity-60"
              )}
            >
              <input
                type="radio"
                name="checkout-payment-method"
                value={option.id}
                checked={checked}
                onChange={() => onChange(option.id)}
                className="mt-1 h-4 w-4 accent-pine"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-ink">
                    <PaymentIcon id={option.id} />
                    {option.label}
                  </span>
                  {option.badge ? (
                    <span className="rounded-full border border-linen bg-white px-2.5 py-0.5 text-[11px] font-medium text-ink-secondary">
                      {option.badge}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                  {option.subtitle}
                </p>
              </div>
            </label>
          );
        })}
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-xs font-medium text-[#9a3b29]">
          {error}
        </p>
      ) : null}

      <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-[#ebd9c1] bg-[#faf3e8]/75 p-4 text-xs leading-relaxed text-[#6b4219]">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <strong>Payment processing is not yet connected.</strong> This is a
          frontend demonstration only. StoreSide does not collect, process, or
          store card numbers, CVVs, or UPI PINs here.
        </p>
      </div>
    </fieldset>
  );
}
