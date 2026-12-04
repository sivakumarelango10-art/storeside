"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Leaf,
  Loader2,
  Lock,
  ShoppingBag,
} from "lucide-react";
import {
  buildDemoOrderConfirmation,
  calculateOrderTotals,
  INITIAL_CHECKOUT_FORM_VALUES,
  validateCheckoutForm,
} from "@/lib/checkout";
import { formatCurrencyFromCents } from "@/lib/format";
import type {
  CheckoutFieldName,
  CheckoutFormValues,
  CheckoutValidationErrors,
} from "@/types/checkout";
import { cn } from "@/lib/utils";
import { useStorefront } from "@/components/providers/storefront-provider";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OrderTotalsBreakdown } from "@/components/checkout/order-totals-breakdown";
import { PaymentMethodSelector } from "@/components/checkout/payment-method-selector";

interface FormFieldProps {
  id: CheckoutFieldName;
  label: string;
  value: string;
  error?: string;
  required?: boolean;
  optionalHint?: string;
  placeholder?: string;
  type?: React.HTMLInputTypeAttribute;
  autoComplete?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  maxLength?: number;
  disabled?: boolean;
  onChange: (field: CheckoutFieldName, value: string) => void;
}

function CheckoutField({
  id,
  label,
  value,
  error,
  required = true,
  optionalHint,
  placeholder,
  type = "text",
  autoComplete,
  inputMode,
  maxLength,
  disabled,
  onChange,
}: FormFieldProps) {
  const errorId = `${id}-error`;
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-ink">
          {label}
          {required ? (
            <span className="ml-0.5 text-[#9a3b29]" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
        {optionalHint ? (
          <span className="text-[11px] text-ink-muted">{optionalHint}</span>
        ) : null}
      </div>
      <Input
        id={id}
        name={id}
        type={type}
        value={value}
        autoComplete={autoComplete}
        inputMode={inputMode}
        maxLength={maxLength}
        disabled={disabled}
        placeholder={placeholder}
        aria-required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => onChange(id, event.target.value)}
        className={cn(
          error && "border-[#b54d38] focus-visible:ring-[#b54d38]"
        )}
      />
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="mt-1.5 text-xs font-medium text-[#9a3b29]"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Interactive StoreSide checkout flow driven directly from persistent cart state. */
export function CheckoutPageClient() {
  const router = useRouter();
  const { isHydrated, bagItems, placeDemoOrder } = useStorefront();

  const [values, setValues] = React.useState<CheckoutFormValues>(
    INITIAL_CHECKOUT_FORM_VALUES
  );
  const [errors, setErrors] = React.useState<CheckoutValidationErrors>({});
  const [submitErrorBanner, setSubmitErrorBanner] = React.useState<
    string | null
  >(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const submittingRef = React.useRef(false);
  const submitTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  React.useEffect(() => {
    return () => {
      if (submitTimerRef.current) {
        clearTimeout(submitTimerRef.current);
      }
    };
  }, []);

  const totals = React.useMemo(
    () => calculateOrderTotals(bagItems),
    [bagItems]
  );

  const updateField = (field: CheckoutFieldName, nextValue: string) => {
    setValues((prev) => ({
      ...prev,
      [field]: field === "pinCode" ? nextValue.replace(/\s+/g, "") : nextValue,
    }));
    if (errors[field]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[field];
        return copy;
      });
    }
    if (submitErrorBanner) {
      setSubmitErrorBanner(null);
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (submittingRef.current || isSubmitting) {
      return;
    }

    if (bagItems.length === 0) {
      setSubmitErrorBanner(
        "Your cart is empty. Add at least one item before placing a demo order."
      );
      return;
    }

    const validationErrors = validateCheckoutForm(values);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setSubmitErrorBanner(
        "Please review the highlighted customer and delivery fields below."
      );
      const firstErrorKey = Object.keys(validationErrors)[0];
      if (firstErrorKey) {
        const firstEl = document.getElementById(firstErrorKey);
        firstEl?.focus();
      }
      return;
    }

    setErrors({});
    setSubmitErrorBanner(null);
    submittingRef.current = true;
    setIsSubmitting(true);

    const itemsSnapshot = [...bagItems];
    const valuesSnapshot = { ...values };

    submitTimerRef.current = setTimeout(() => {
      const demoOrder = buildDemoOrderConfirmation(
        valuesSnapshot,
        itemsSnapshot
      );
      placeDemoOrder(demoOrder);
      router.push("/order-success");
    }, 350);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Shopping Cart", href: "/cart" },
          { label: "Checkout" },
        ]}
      />

      <div className="flex flex-col justify-between gap-4 border-b border-linen pb-6 sm:flex-row sm:items-end">
        <div>
          <div className="mb-2.5 flex flex-wrap items-center gap-2">
            <Badge variant="eco">
              <Leaf className="h-3 w-3" aria-hidden="true" />
              Plastic-Free Fulfillment
            </Badge>
            <Badge variant="warm">Frontend Demonstration</Badge>
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            Checkout
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            Complete your delivery details and choose a demo payment preference.
          </p>
        </div>

        <Link
          href="/cart"
          className="inline-flex items-center gap-2 text-sm font-semibold text-pine hover:text-pine-hover"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Cart
        </Link>
      </div>

      {!isHydrated ? (
        <div
          role="status"
          aria-label="Loading checkout"
          className="mt-8 grid gap-8 lg:grid-cols-12"
        >
          <div className="space-y-6 lg:col-span-7">
            <div className="h-56 animate-pulse rounded-3xl border border-linen bg-surface" />
            <div className="h-72 animate-pulse rounded-3xl border border-linen bg-surface" />
          </div>
          <div className="h-96 animate-pulse rounded-3xl border border-linen bg-surface lg:col-span-5" />
        </div>
      ) : bagItems.length === 0 && !isSubmitting ? (
        <div
          role="status"
          className="mt-10 flex flex-col items-center justify-center rounded-3xl border border-dashed border-linen bg-surface/65 px-6 py-16 text-center"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-sage text-pine">
            <ShoppingBag className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-2xl font-semibold text-ink">
            Your cart is empty
          </h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-secondary">
            Checkout requires at least one product in your cart. Browse
            StoreSide independent goods or return to your cart first.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/products"
              className="inline-flex h-11 items-center justify-center rounded-full bg-pine px-7 text-sm font-semibold text-white transition-colors hover:bg-pine-hover"
            >
              Browse Products
            </Link>
            <Link
              href="/cart"
              className="inline-flex h-11 items-center justify-center rounded-full border border-linen bg-white px-6 text-sm font-semibold text-ink transition-colors hover:bg-surface"
            >
              Return to Cart
            </Link>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="mt-8 grid gap-8 lg:grid-cols-12"
        >
          {/* Left Column: Customer Info, Address & Payment Selection */}
          <div className="space-y-6 lg:col-span-7">
            {submitErrorBanner ? (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] p-4 text-sm text-[#8a3423]"
              >
                <AlertCircle
                  className="mt-0.5 h-5 w-5 shrink-0"
                  aria-hidden="true"
                />
                <p className="font-medium">{submitErrorBanner}</p>
              </div>
            ) : null}

            {/* Customer Information */}
            <section
              aria-labelledby="customer-info-heading"
              className="rounded-3xl border border-linen bg-white p-6"
            >
              <h2
                id="customer-info-heading"
                className="font-display text-xl font-semibold text-ink"
              >
                Customer Information
              </h2>
              <p className="mt-1 text-sm text-ink-secondary">
                Used only for this demo order summary—no account login is
                required.
              </p>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <CheckoutField
                    id="fullName"
                    label="Full Name"
                    value={values.fullName}
                    error={errors.fullName}
                    autoComplete="name"
                    placeholder="e.g., Ananya Sharma"
                    disabled={isSubmitting}
                    onChange={updateField}
                  />
                </div>
                <CheckoutField
                  id="email"
                  label="Email Address"
                  type="email"
                  value={values.email}
                  error={errors.email}
                  autoComplete="email"
                  placeholder="you@example.com"
                  disabled={isSubmitting}
                  onChange={updateField}
                />
                <CheckoutField
                  id="mobileNumber"
                  label="Mobile Number"
                  type="tel"
                  inputMode="tel"
                  value={values.mobileNumber}
                  error={errors.mobileNumber}
                  autoComplete="tel"
                  placeholder="9876543210"
                  disabled={isSubmitting}
                  onChange={updateField}
                />
              </div>
            </section>

            {/* Delivery Address */}
            <section
              aria-labelledby="delivery-address-heading"
              className="rounded-3xl border border-linen bg-white p-6"
            >
              <h2
                id="delivery-address-heading"
                className="font-display text-xl font-semibold text-ink"
              >
                Delivery Address
              </h2>
              <p className="mt-1 text-sm text-ink-secondary">
                Where independent makers would ship your plastic-free parcel.
              </p>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <CheckoutField
                    id="houseDetails"
                    label="House / Flat / Building Details"
                    value={values.houseDetails}
                    error={errors.houseDetails}
                    autoComplete="address-line1"
                    placeholder="Flat 4B, Maple Courtyard"
                    disabled={isSubmitting}
                    onChange={updateField}
                  />
                </div>

                <div className="sm:col-span-2">
                  <CheckoutField
                    id="street"
                    label="Street / Locality"
                    value={values.street}
                    error={errors.street}
                    autoComplete="address-line2"
                    placeholder="12th Main Road, Indiranagar"
                    disabled={isSubmitting}
                    onChange={updateField}
                  />
                </div>

                <CheckoutField
                  id="city"
                  label="City"
                  value={values.city}
                  error={errors.city}
                  autoComplete="address-level2"
                  placeholder="Bengaluru"
                  disabled={isSubmitting}
                  onChange={updateField}
                />

                <CheckoutField
                  id="state"
                  label="State"
                  value={values.state}
                  error={errors.state}
                  autoComplete="address-level1"
                  placeholder="Karnataka"
                  disabled={isSubmitting}
                  onChange={updateField}
                />

                <CheckoutField
                  id="pinCode"
                  label="PIN Code"
                  inputMode="numeric"
                  maxLength={6}
                  value={values.pinCode}
                  error={errors.pinCode}
                  autoComplete="postal-code"
                  placeholder="560038"
                  disabled={isSubmitting}
                  onChange={updateField}
                />

                <CheckoutField
                  id="landmark"
                  label="Landmark"
                  required={false}
                  optionalHint="Optional"
                  value={values.landmark}
                  error={errors.landmark}
                  placeholder="Near botanical park"
                  disabled={isSubmitting}
                  onChange={updateField}
                />
              </div>
            </section>

            {/* Payment Method */}
            <PaymentMethodSelector
              selectedMethod={values.paymentMethod}
              error={errors.paymentMethod}
              disabled={isSubmitting}
              onChange={(method) => updateField("paymentMethod", method)}
            />
          </div>

          {/* Right Column: Dynamic Order Summary */}
          <aside aria-label="Checkout order summary" className="lg:col-span-5">
            <div className="sticky top-24 rounded-3xl border border-linen bg-surface/75 p-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xl font-semibold text-ink">
                  Order Summary
                </h2>
                <span className="font-mono text-xs font-medium text-ink-muted">
                  {totals.itemCount}{" "}
                  {totals.itemCount === 1 ? "item" : "items"}
                </span>
              </div>

              {/* Cart Line Items */}
              <ul className="mt-5 max-h-80 space-y-3 overflow-y-auto pr-1">
                {bagItems.map(({ product, quantity }) => (
                  <li
                    key={product.id}
                    className="flex items-center gap-3.5 rounded-2xl border border-linen bg-white p-3"
                  >
                    <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-surface-muted">
                      <Image
                        src={product.imageSrc}
                        alt={product.imageAlt}
                        fill
                        sizes="64px"
                        className="object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">
                        {product.name}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        Qty {quantity} ×{" "}
                        <span className="font-mono">
                          {formatCurrencyFromCents(product.priceCents)}
                        </span>
                      </p>
                    </div>
                    <p className="font-mono text-sm font-semibold text-ink">
                      {formatCurrencyFromCents(product.priceCents * quantity)}
                    </p>
                  </li>
                ))}
              </ul>

              {/* Dynamic Shipping & Eco-Bundle Discount Hint */}
              {totals.remainingForBundleDiscountCents > 0 ? (
                <p className="mt-4 rounded-xl border border-linen bg-white px-3.5 py-2.5 text-xs text-ink-secondary">
                  Add{" "}
                  <span className="font-mono font-semibold text-pine">
                    {formatCurrencyFromCents(
                      totals.remainingForBundleDiscountCents
                    )}
                  </span>{" "}
                  more to unlock the 10% Studio Eco-Bundle discount.
                </p>
              ) : null}

              <div className="mt-5">
                <OrderTotalsBreakdown totals={totals} />
              </div>

              <div className="mt-6 space-y-3">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={isSubmitting || bagItems.length === 0}
                  className="w-full"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                      Creating Demo Order...
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4" aria-hidden="true" />
                      Place Demo Order (
                      {formatCurrencyFromCents(totals.payableTotalCents)})
                    </>
                  )}
                </Button>

                <Link
                  href="/cart"
                  className="inline-flex h-11 w-full items-center justify-center rounded-full border border-linen bg-white px-6 text-sm font-semibold text-ink transition-colors hover:bg-surface"
                >
                  Back to Cart
                </Link>
              </div>

              <p className="mt-4 text-center text-xs leading-relaxed text-ink-muted">
                Demo checkout creates a local preview confirmation only—no real
                order or payment charge is executed.
              </p>
            </div>
          </aside>
        </form>
      )}
    </div>
  );
}
