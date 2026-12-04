"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Loader2,
  MapPin,
  PackageCheck,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { useStorefront } from "@/components/providers/storefront-provider";
import { getApiErrorMessage } from "@/lib/api-client";
import { listAddresses } from "@/lib/api/addresses";
import { previewCheckout, submitCheckout } from "@/lib/api/orders";
import { formatCurrency } from "@/lib/format";
import { formatOrderStatusLabel } from "@/lib/order-ui";
import type {
  CheckoutPreviewResponse,
  CheckoutSubmitResponse,
  DemoPaymentOutcome,
  SaveAddressInput,
  UserAddress,
} from "@/types/api";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `chk_${crypto.randomUUID()}`;
  }
  return `chk_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

/** Protected customer checkout page with live backend verification, address selection, and simulated demo payments. */
export function CheckoutPageClient() {
  const router = useRouter();
  const { isLoading: isAuthLoading, isAuthenticated, profile, getAccessToken } =
    useAuth();
  const { refreshCart } = useStorefront();

  const [preview, setPreview] = React.useState<CheckoutPreviewResponse | null>(
    null
  );
  const [addresses, setAddresses] = React.useState<UserAddress[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const [addressMode, setAddressMode] = React.useState<"saved" | "new">(
    "saved"
  );
  const [selectedAddressId, setSelectedAddressId] = React.useState<string>("");
  const [recipientName, setRecipientName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [label, setLabel] = React.useState("Home");
  const [line1, setLine1] = React.useState("");
  const [line2, setLine2] = React.useState("");
  const [city, setCity] = React.useState("");
  const [stateName, setStateName] = React.useState("");
  const [postalCode, setPostalCode] = React.useState("");
  const [countryCode, setCountryCode] = React.useState("IN");
  const [saveNewAddress, setSaveNewAddress] = React.useState(true);

  const [notes, setNotes] = React.useState("");
  const [demoOutcome, setDemoOutcome] =
    React.useState<DemoPaymentOutcome>("successful");
  const [submitting, setSubmitting] = React.useState(false);
  const [confirmation, setConfirmation] =
    React.useState<CheckoutSubmitResponse | null>(null);

  const idempotencyKeyRef = React.useRef<string>(generateIdempotencyKey());
  const [reloadNonce, setReloadNonce] = React.useState(0);

  React.useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      router.replace("/login?next=/checkout");
    }
  }, [isAuthLoading, isAuthenticated, router]);

  React.useEffect(() => {
    if (!isAuthenticated || !profile?.id) return;
    let active = true;
    const controller = new AbortController();

    void Promise.resolve().then(async () => {
      if (!active) return;
      const token = await getAccessToken();
      if (!active || !token) return;
      setLoading(true);
      setErrorMessage(null);

      try {
        const [previewData, savedAddresses] = await Promise.all([
          previewCheckout(token, undefined, controller.signal),
          listAddresses(token, controller.signal),
        ]);
        if (!active) return;

        setPreview(previewData);
        setAddresses(savedAddresses);

        if (savedAddresses.length > 0) {
          const defaultAddr =
            savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0]!;
          setSelectedAddressId(defaultAddr.id);
          setAddressMode("saved");
        } else {
          setAddressMode("new");
          setRecipientName((prev) => prev || profile.fullName || "");
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getApiErrorMessage(error));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [isAuthenticated, profile?.id, profile?.fullName, getAccessToken, reloadNonce]);

  const handlePlaceOrder = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !preview) return;
    setErrorMessage(null);

    if (!preview.canCheckout) {
      setErrorMessage(
        preview.blockingIssues[0] ??
          "Resolve cart stock or availability issues before placing an order."
      );
      return;
    }

    let inlineAddress: SaveAddressInput | undefined;
    if (addressMode === "saved") {
      if (!selectedAddressId) {
        setErrorMessage("Please select a saved delivery address.");
        return;
      }
    } else {
      if (recipientName.trim().length < 2) {
        setErrorMessage("Recipient name is required (at least 2 characters).");
        return;
      }
      if (line1.trim().length < 3) {
        setErrorMessage("Street address line 1 is required.");
        return;
      }
      if (city.trim().length < 2 || stateName.trim().length < 2) {
        setErrorMessage("City and state are required.");
        return;
      }
      if (postalCode.trim().length < 3) {
        setErrorMessage("Postal code is required.");
        return;
      }
      if (!/^[A-Z]{2}$/.test(countryCode.trim().toUpperCase())) {
        setErrorMessage("Country code must be a 2-letter uppercase ISO code (e.g. IN).");
        return;
      }
      inlineAddress = {
        label: label.trim() || null,
        recipientName: recipientName.trim(),
        phone: phone.trim() || null,
        line1: line1.trim(),
        line2: line2.trim() || null,
        city: city.trim(),
        state: stateName.trim(),
        postalCode: postalCode.trim(),
        countryCode: countryCode.trim().toUpperCase(),
      };
    }

    const token = await getAccessToken();
    if (!token) {
      setErrorMessage("Your session has expired. Please sign in again.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await submitCheckout(token, {
        idempotencyKey: idempotencyKeyRef.current,
        ...(addressMode === "saved"
          ? { addressId: selectedAddressId }
          : { address: inlineAddress, saveAddress: saveNewAddress }),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        demoPaymentOutcome: demoOutcome,
      });

      setConfirmation(result);
      idempotencyKeyRef.current = generateIdempotencyKey();
      await refreshCart();
    } catch (error) {
      // On demo payment failure or transient conflict, show message; allow retry safely.
      if (demoOutcome === "failed") {
        idempotencyKeyRef.current = generateIdempotencyKey();
      }
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  if (isAuthLoading || (!isAuthenticated && !confirmation)) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="h-48 animate-pulse rounded-3xl bg-surface-muted" />
      </div>
    );
  }

  if (confirmation) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-[#cfe0d4] bg-white p-8 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linen pb-5">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-sage text-pine">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <Badge variant="eco">Order Confirmed · Simulated Demo</Badge>
                <h1 className="mt-1.5 font-display text-2xl font-semibold text-ink sm:text-3xl">
                  {confirmation.orders.length === 1
                    ? `Order ${confirmation.orders[0]!.orderNumber} placed`
                    : `${confirmation.orders.length} store orders placed`}
                </h1>
              </div>
            </div>
            <p className="font-mono text-xl font-semibold text-ink">
              {formatCurrency(confirmation.grandTotal, confirmation.currency)}
            </p>
          </div>

          <p className="mt-4 rounded-2xl border border-[#e8d5b5] bg-[#fdf8ef] px-4 py-3 text-xs text-[#8a5a19]">
            {confirmation.demoDisclaimer}
          </p>

          <div className="mt-6 space-y-4">
            {confirmation.orders.map((order) => (
              <article
                key={order.id}
                className="rounded-2xl border border-linen bg-surface/45 p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-sm font-semibold text-ink">
                      {order.orderNumber}
                    </p>
                    <p className="text-xs text-ink-secondary">
                      Fulfilled by {order.storeName} · {order.itemCount}{" "}
                      {order.itemCount === 1 ? "item" : "items"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="eco">
                      {formatOrderStatusLabel(order.status)}
                    </Badge>
                    <Link
                      href={`/account/orders/${order.id}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-pine px-4 text-xs font-semibold text-white transition-colors hover:bg-pine-hover"
                    >
                      <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      View Order Details
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/account/orders"
              className="inline-flex h-11 items-center justify-center rounded-full border border-linen bg-white px-6 text-sm font-semibold text-ink hover:bg-surface"
            >
              View All Orders
            </Link>
            <Link
              href="/products"
              className="inline-flex h-11 items-center justify-center rounded-full bg-surface-sage px-6 text-sm font-semibold text-pine hover:bg-[#dce8df]"
            >
              Continue Shopping
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Cart", href: "/cart" },
          { label: "Checkout" },
        ]}
      />

      <div className="flex flex-col justify-between gap-4 border-b border-linen pb-6 sm:flex-row sm:items-end">
        <div>
          <Badge variant="warm">Demo Checkout Mode</Badge>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            Checkout &amp; Delivery
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Verified pricing and inventory with simulated demo payment processing.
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

      {loading ? (
        <div
          role="status"
          aria-label="Loading checkout summary"
          className="mt-8 grid gap-8 lg:grid-cols-12"
        >
          <div className="h-80 animate-pulse rounded-3xl bg-surface-muted lg:col-span-7" />
          <div className="h-80 animate-pulse rounded-3xl bg-surface-muted lg:col-span-5" />
        </div>
      ) : !preview || preview.stores.length === 0 ? (
        <div className="mt-10 rounded-3xl border border-dashed border-linen bg-surface/60 p-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-surface-sage text-pine">
            <ShoppingBag className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-2xl font-semibold text-ink">
            Nothing to check out yet
          </h2>
          <p className="mt-2 text-sm text-ink-secondary">
            {errorMessage ??
              "Add active in-stock items to your shopping cart before proceeding to checkout."}
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              href="/products"
              className="inline-flex h-11 items-center justify-center rounded-full bg-pine px-7 text-sm font-semibold text-white hover:bg-pine-hover"
            >
              Browse Products
            </Link>
            <Button
              variant="outline"
              onClick={() => setReloadNonce((n) => n + 1)}
            >
              Retry
            </Button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handlePlaceOrder}
          noValidate
          className="mt-8 grid gap-8 lg:grid-cols-12"
        >
          {/* Left column: Address, Notes & Demo Payment Simulator */}
          <div className="space-y-6 lg:col-span-7">
            {errorMessage ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-sm font-medium text-[#9a3b29]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            ) : null}

            {!preview.canCheckout && preview.blockingIssues.length > 0 ? (
              <div
                role="alert"
                className="space-y-1.5 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs text-[#9a3b29]"
              >
                <p className="font-semibold">
                  Stock or availability issues must be resolved in your cart:
                </p>
                <ul className="list-disc pl-5">
                  {preview.blockingIssues.map((issue, idx) => (
                    <li key={idx}>{issue}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Delivery Address Card */}
            <section
              aria-labelledby="checkout-address-heading"
              className="rounded-3xl border border-linen bg-white p-6 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-linen pb-4">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-surface-sage text-pine">
                    <MapPin className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2
                      id="checkout-address-heading"
                      className="font-display text-xl font-semibold text-ink"
                    >
                      Delivery Address
                    </h2>
                    <p className="text-xs text-ink-muted">
                      Choose a saved address or enter a shipping address
                    </p>
                  </div>
                </div>

                {addresses.length > 0 ? (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={addressMode === "saved" ? "primary" : "outline"}
                      onClick={() => setAddressMode("saved")}
                    >
                      Saved ({addresses.length})
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={addressMode === "new" ? "primary" : "outline"}
                      onClick={() => setAddressMode("new")}
                    >
                      New Address
                    </Button>
                  </div>
                ) : null}
              </div>

              {addressMode === "saved" && addresses.length > 0 ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {addresses.map((addr) => {
                    const checked = selectedAddressId === addr.id;
                    return (
                      <label
                        key={addr.id}
                        className={`block cursor-pointer rounded-2xl border p-4 transition-colors ${
                          checked
                            ? "border-pine bg-surface-sage/45"
                            : "border-linen bg-surface/40 hover:bg-surface"
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <input
                            type="radio"
                            name="selectedAddress"
                            checked={checked}
                            onChange={() => setSelectedAddressId(addr.id)}
                            className="mt-1 h-4 w-4 text-pine focus:ring-pine"
                          />
                          <div className="text-xs">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-ink">
                                {addr.recipientName}
                              </span>
                              {addr.label ? (
                                <Badge variant="neutral">{addr.label}</Badge>
                              ) : null}
                              {addr.isDefault ? (
                                <Badge variant="eco">Default</Badge>
                              ) : null}
                            </div>
                            <p className="mt-1 leading-relaxed text-ink-secondary">
                              {addr.line1}
                              {addr.line2 ? `, ${addr.line2}` : ""}
                              <br />
                              {addr.city}, {addr.state} {addr.postalCode} (
                              {addr.countryCode})
                            </p>
                            {addr.phone ? (
                              <p className="mt-1 font-mono text-[11px] text-ink-muted">
                                {addr.phone}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="chk-label"
                        className="block text-xs font-semibold text-ink uppercase"
                      >
                        Label
                      </label>
                      <Input
                        id="chk-label"
                        value={label}
                        onChange={(e) => setLabel(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="chk-recipient"
                        className="block text-xs font-semibold text-ink uppercase"
                      >
                        Recipient Name
                      </label>
                      <Input
                        id="chk-recipient"
                        required
                        value={recipientName}
                        onChange={(e) => setRecipientName(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="chk-phone"
                        className="block text-xs font-semibold text-ink uppercase"
                      >
                        Phone
                      </label>
                      <Input
                        id="chk-phone"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 ..."
                        className="mt-1"
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="chk-line1"
                        className="block text-xs font-semibold text-ink uppercase"
                      >
                        Address Line 1
                      </label>
                      <Input
                        id="chk-line1"
                        required
                        value={line1}
                        onChange={(e) => setLine1(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="chk-line2"
                        className="block text-xs font-semibold text-ink uppercase"
                      >
                        Address Line 2 (Optional)
                      </label>
                      <Input
                        id="chk-line2"
                        value={line2}
                        onChange={(e) => setLine2(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-4">
                    <div>
                      <label
                        htmlFor="chk-city"
                        className="block text-xs font-semibold text-ink uppercase"
                      >
                        City
                      </label>
                      <Input
                        id="chk-city"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="chk-state"
                        className="block text-xs font-semibold text-ink uppercase"
                      >
                        State
                      </label>
                      <Input
                        id="chk-state"
                        required
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="chk-postal"
                        className="block text-xs font-semibold text-ink uppercase"
                      >
                        Postal Code
                      </label>
                      <Input
                        id="chk-postal"
                        required
                        value={postalCode}
                        onChange={(e) => setPostalCode(e.target.value)}
                        className="mt-1 font-mono"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="chk-country"
                        className="block text-xs font-semibold text-ink uppercase"
                      >
                        Country
                      </label>
                      <Input
                        id="chk-country"
                        required
                        maxLength={2}
                        value={countryCode}
                        onChange={(e) =>
                          setCountryCode(e.target.value.toUpperCase())
                        }
                        className="mt-1 font-mono uppercase"
                      />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-ink">
                    <input
                      type="checkbox"
                      checked={saveNewAddress}
                      onChange={(e) => setSaveNewAddress(e.target.checked)}
                      className="h-4 w-4 rounded border-linen text-pine focus:ring-pine"
                    />
                    Save this address to my account for future checkouts
                  </label>
                </div>
              )}
            </section>

            {/* Demo Payment Simulator */}
            <section
              aria-labelledby="checkout-payment-heading"
              className="rounded-3xl border border-linen bg-white p-6 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2 border-b border-linen pb-4">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-surface-sage text-pine">
                    <CreditCard className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2
                      id="checkout-payment-heading"
                      className="font-display text-xl font-semibold text-ink"
                    >
                      Demo Payment Simulator
                    </h2>
                    <p className="text-xs text-ink-muted">
                      Simulated payment workflow · no real bank or card gateway is connected
                    </p>
                  </div>
                </div>
                <Badge variant="warm">Simulated Demo</Badge>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {(
                  [
                    {
                      value: "successful" as const,
                      title: "Pay (Demo Success)",
                      desc: "Marks demo payment paid & confirms order",
                    },
                    {
                      value: "pending" as const,
                      title: "Pay (Demo Pending)",
                      desc: "Places order in pending payment state",
                    },
                    {
                      value: "failed" as const,
                      title: "Simulate Failure",
                      desc: "Tests payment failure with zero stock deduction",
                    },
                  ] as const
                ).map((option) => (
                  <label
                    key={option.value}
                    className={`block cursor-pointer rounded-2xl border p-3.5 text-xs transition-colors ${
                      demoOutcome === option.value
                        ? "border-pine bg-surface-sage/45"
                        : "border-linen bg-surface/40 hover:bg-surface"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <input
                        type="radio"
                        name="demoOutcome"
                        checked={demoOutcome === option.value}
                        onChange={() => setDemoOutcome(option.value)}
                        className="mt-0.5 h-4 w-4 text-pine focus:ring-pine"
                      />
                      <div>
                        <p className="font-semibold text-ink">{option.title}</p>
                        <p className="mt-1 text-ink-secondary">{option.desc}</p>
                      </div>
                    </div>
                  </label>
                ))}
              </div>

              <div className="mt-4">
                <label
                  htmlFor="chk-notes"
                  className="block text-xs font-semibold text-ink uppercase"
                >
                  Delivery Instructions (Optional)
                </label>
                <Input
                  id="chk-notes"
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional plastic-free packing or gate instructions"
                  className="mt-1.5"
                />
              </div>
            </section>
          </div>

          {/* Right column: Authoritative Store Breakdown & Totals */}
          <aside className="lg:col-span-5">
            <div className="sticky top-24 space-y-5 rounded-3xl border border-linen bg-surface/75 p-6">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-semibold text-ink">
                  Verified Summary
                </h2>
                <Badge variant="eco">Server Verified</Badge>
              </div>

              <div className="space-y-4">
                {preview.stores.map((group) => (
                  <div
                    key={group.storeId}
                    className="rounded-2xl border border-linen bg-white p-4"
                  >
                    <p className="text-xs font-semibold text-pine">
                      {group.storeName}
                    </p>
                    <ul className="mt-3 space-y-3 border-b border-linen pb-3">
                      {group.items.map((item) => (
                        <li
                          key={item.cartItemId}
                          className="flex items-center gap-3 text-xs"
                        >
                          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-surface-muted">
                            <Image
                              src={item.imageUrl ?? "/images/product-ceramic.jpg"}
                              alt={item.productTitle}
                              fill
                              sizes="48px"
                              className="object-cover"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-ink">
                              {item.productTitle}
                            </p>
                            <p className="text-ink-muted">
                              {item.variantTitle} · Qty {item.quantity} ×{" "}
                              {formatCurrency(item.unitPrice, item.currency)}
                            </p>
                          </div>
                          <span className="font-mono font-semibold text-ink">
                            {formatCurrency(item.lineTotal, item.currency)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    <dl className="mt-3 space-y-1 text-xs text-ink-secondary">
                      <div className="flex justify-between">
                        <dt>Store Subtotal</dt>
                        <dd className="font-mono text-ink">
                          {formatCurrency(group.subtotal, group.currency)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt>Shipping</dt>
                        <dd className="font-mono text-pine">
                          {group.shippingTotal === 0
                            ? "Free"
                            : formatCurrency(group.shippingTotal, group.currency)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt>Tax (5%)</dt>
                        <dd className="font-mono text-ink">
                          {formatCurrency(group.taxTotal, group.currency)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ))}
              </div>

              <dl className="space-y-2.5 border-t border-linen pt-4 text-sm">
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Merchandise Subtotal</dt>
                  <dd className="font-mono font-semibold text-ink">
                    {formatCurrency(preview.subtotal, preview.currency)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Total Shipping</dt>
                  <dd className="font-mono font-semibold text-pine">
                    {preview.shippingTotal === 0
                      ? "Free"
                      : formatCurrency(preview.shippingTotal, preview.currency)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">
                    Estimated GST / Tax ({Math.round(preview.taxRate * 100)}%)
                  </dt>
                  <dd className="font-mono font-medium text-ink">
                    {formatCurrency(preview.taxTotal, preview.currency)}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-linen pt-3 text-base">
                  <dt className="font-semibold text-ink">Final Order Total</dt>
                  <dd className="font-mono text-xl font-semibold text-ink">
                    {formatCurrency(preview.grandTotal, preview.currency)}
                  </dd>
                </div>
              </dl>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                disabled={submitting || !preview.canCheckout}
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Processing Demo Order...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    Place Simulated Demo Order
                  </>
                )}
              </Button>

              <p className="flex items-start gap-2 text-xs text-ink-muted">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-pine"
                  aria-hidden="true"
                />
                {preview.demoDisclaimer}
              </p>
            </div>
          </aside>
        </form>
      )}
    </div>
  );
}
