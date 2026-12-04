import { formatCurrencyFromCents } from "@/lib/format";
import type { OrderSummaryCalculation } from "@/types/checkout";

interface OrderTotalsBreakdownProps {
  totals: OrderSummaryCalculation;
  payableLabel?: string;
}

/** Shared order price breakdown used across Cart, Checkout, and Order Confirmation. */
export function OrderTotalsBreakdown({
  totals,
  payableLabel = "Final Payable Amount",
}: OrderTotalsBreakdownProps) {
  return (
    <dl className="space-y-3 border-t border-linen pt-4 text-sm">
      <div className="flex items-center justify-between gap-3">
        <dt className="text-ink-secondary">
          Item Subtotal ({totals.itemCount}{" "}
          {totals.itemCount === 1 ? "item" : "items"})
        </dt>
        <dd className="font-mono font-semibold text-ink">
          {formatCurrencyFromCents(totals.itemSubtotalCents)}
        </dd>
      </div>

      <div className="flex items-center justify-between gap-3">
        <dt className="text-ink-secondary">Plastic-Free Shipping</dt>
        <dd className="font-mono font-semibold text-pine">
          {totals.shippingFeeCents === 0
            ? "Free"
            : formatCurrencyFromCents(totals.shippingFeeCents)}
        </dd>
      </div>

      {totals.discountCents > 0 ? (
        <div className="flex items-center justify-between gap-3">
          <dt className="text-pine">
            {totals.discountLabel ?? "Eco-Bundle Discount"}
          </dt>
          <dd className="font-mono font-semibold text-pine">
            -{formatCurrencyFromCents(totals.discountCents)}
          </dd>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3 border-t border-linen pt-4 text-base">
        <dt className="font-semibold text-ink">{payableLabel}</dt>
        <dd className="font-mono text-xl font-semibold text-ink">
          {formatCurrencyFromCents(totals.payableTotalCents)}
        </dd>
      </div>
    </dl>
  );
}
