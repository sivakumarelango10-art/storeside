"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  CreditCard,
  Loader2,
  MapPin,
  Package,
  RefreshCw,
  ShieldCheck,
  Truck,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { ApiClientError, getApiErrorMessage } from "@/lib/api-client";
import { cancelCustomerOrder, getCustomerOrder } from "@/lib/api/orders";
import { getCustomerPaymentLedger } from "@/lib/api/payments";
import { formatCurrency } from "@/lib/format";
import {
  formatDisplayPaymentLabel,
  formatOrderDateTime,
  formatOrderStatusLabel,
  getOrderStatusBadgeVariant,
  getPaymentBadgeVariant,
} from "@/lib/order-ui";
import type { OrderDetail, PaymentRecordWithLedger } from "@/types/api";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface CustomerOrderDetailClientProps {
  orderId: string;
}

export function CustomerOrderDetailClient({
  orderId,
}: CustomerOrderDetailClientProps) {
  const router = useRouter();
  const { isLoading: isAuthLoading, isAuthenticated, profile, getAccessToken } =
    useAuth();

  const [order, setOrder] = React.useState<OrderDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [notFoundState, setNotFoundState] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState("");
  const [cancelling, setCancelling] = React.useState(false);
  const [paymentLedger, setPaymentLedger] =
    React.useState<PaymentRecordWithLedger | null>(null);
  const [ledgerLoading, setLedgerLoading] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  React.useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      router.replace(`/login?next=${encodeURIComponent(`/account/orders/${orderId}`)}`);
    }
  }, [isAuthLoading, isAuthenticated, orderId, router]);

  React.useEffect(() => {
    if (!isAuthenticated || !profile?.id) return;
    let active = true;
    const controller = new AbortController();

    void Promise.resolve().then(async () => {
      if (!active) return;
      const token = await getAccessToken();
      if (!active || !token) return;
      setLoading(true);
      setNotFoundState(false);
      setErrorMessage(null);
      try {
        const detail = await getCustomerOrder(token, orderId, controller.signal);
        if (!active) return;
        setOrder(detail);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (!active) return;
        if (error instanceof ApiClientError && error.isNotFound) {
          setNotFoundState(true);
        } else {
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
  }, [isAuthenticated, profile?.id, orderId, reloadNonce, getAccessToken]);

  // Gently poll while a simulated demo refund is pending so customer sees status transition cleanly.
  const isRefundPending = order?.refund?.status === "pending";
  React.useEffect(() => {
    if (!isRefundPending || !isAuthenticated) return;
    let active = true;
    const interval = setInterval(() => {
      void getAccessToken().then(async (token) => {
        if (!active || !token) return;
        try {
          const fresh = await getCustomerOrder(token, orderId);
          if (!active) return;
          setOrder(fresh);
          if (fresh.refund?.status === "succeeded") {
            setNotice("Simulated demo refund completed.");
          }
        } catch {
          // Ignore transient poll errors; next tick or manual refresh recovers.
        }
      });
    }, 3500);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isRefundPending, isAuthenticated, orderId, getAccessToken]);

  const handleConfirmCancel = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (!order || cancelling) return;
    const token = await getAccessToken();
    if (!token) return;

    setCancelling(true);
    setErrorMessage(null);
    setNotice(null);
    try {
      const updated = await cancelCustomerOrder(
        token,
        order.id,
        cancelReason.trim() || undefined
      );
      setOrder(updated);
      setCancelOpen(false);
      setCancelReason("");
      setNotice(
        updated.refund?.status === "pending"
          ? "Order cancelled, stock restored, and simulated demo refund initiated (Pending)."
          : "Order cancelled and inventory restored."
      );
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setCancelling(false);
    }
  };

  if (isAuthLoading || !isAuthenticated) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="h-56 animate-pulse rounded-3xl bg-surface-muted" />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="h-72 animate-pulse rounded-3xl bg-surface-muted" />
      </div>
    );
  }

  if (notFoundState || !order) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-6 lg:px-8">
        <Badge variant="neutral">404 · Not Found</Badge>
        <h1 className="mt-4 font-display text-3xl font-semibold text-ink">
          Order not found
        </h1>
        <p className="mt-2 text-sm text-ink-secondary">
          {errorMessage ?? "This order could not be found under your account."}
        </p>
        <Link
          href="/account/orders"
          className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-pine px-7 text-sm font-semibold text-white hover:bg-pine-hover"
        >
          Back to Order History
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Account", href: "/account" },
          { label: "Orders", href: "/account/orders" },
          { label: order.orderNumber },
        ]}
      />

      <div className="flex flex-col justify-between gap-4 border-b border-linen pb-6 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={getOrderStatusBadgeVariant(order.status)}>
              {formatOrderStatusLabel(order.status)}
            </Badge>
            <Badge variant={getPaymentBadgeVariant(order.displayPaymentStatus)}>
              {formatDisplayPaymentLabel(order.displayPaymentStatus)}
            </Badge>
          </div>
          <h1 className="mt-2 font-mono text-2xl font-semibold text-ink sm:text-3xl">
            {order.orderNumber}
          </h1>
          <p className="mt-1 text-xs text-ink-secondary">
            Sold by{" "}
            <Link
              href={`/stores/${order.storeSlug}`}
              className="font-semibold text-pine hover:underline"
            >
              {order.storeName}
            </Link>{" "}
            · Placed {formatOrderDateTime(order.placedAt)}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          {order.canCancel ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setCancelOpen((o) => !o)}
              className="border-[#e6cbc4] text-[#9a3b29] hover:bg-[#fdf7f5]"
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Cancel Order
            </Button>
          ) : null}
          <Link
            href="/account/orders"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-linen bg-white px-4 text-xs font-semibold text-ink hover:bg-surface"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            All Orders
          </Link>
        </div>
      </div>

      {notice ? (
        <div
          role="status"
          className="mt-5 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
        >
          {notice}
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="mt-5 flex items-center gap-2 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {errorMessage}
        </div>
      ) : null}

      {cancelOpen && order.canCancel ? (
        <form
          onSubmit={handleConfirmCancel}
          className="mt-5 space-y-3 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] p-5"
        >
          <p className="text-sm font-semibold text-[#9a3b29]">
            Cancel order {order.orderNumber}?
          </p>
          <p className="text-xs text-ink-secondary">
            Inventory will be restored immediately. If paid via demo mode, a simulated demo refund will start in Pending state.
          </p>
          <div>
            <label
              htmlFor="cancel-reason"
              className="block text-xs font-semibold text-ink uppercase"
            >
              Reason (Optional)
            </label>
            <Input
              id="cancel-reason"
              maxLength={400}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Changed mind / ordered wrong variant"
              className="mt-1 bg-white"
            />
          </div>
          <div className="flex gap-2">
            <Button
              type="submit"
              size="sm"
              variant="primary"
              disabled={cancelling}
            >
              {cancelling ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Cancelling...
                </>
              ) : (
                "Confirm Cancellation"
              )}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCancelOpen(false)}
            >
              Keep Order
            </Button>
          </div>
        </form>
      ) : null}

      <div className="mt-8 grid gap-6 lg:grid-cols-12">
        {/* Items & Totals */}
        <div className="space-y-6 lg:col-span-7">
          <section className="rounded-3xl border border-linen bg-white p-6">
            <div className="flex items-center gap-2 border-b border-linen pb-3">
              <Package className="h-4 w-4 text-pine" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-ink">
                Items ({order.itemCount})
              </h2>
            </div>

            <ul className="mt-4 divide-y divide-linen">
              {order.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-semibold text-ink">{item.productTitle}</p>
                    <p className="text-xs text-ink-muted">
                      {item.variantTitle} · SKU {item.sku} · Qty {item.quantity}{" "}
                      × {formatCurrency(item.unitPrice, order.currency)}
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-ink">
                    {formatCurrency(item.lineTotal, order.currency)}
                  </span>
                </li>
              ))}
            </ul>

            <dl className="mt-4 space-y-2 border-t border-linen pt-4 text-xs text-ink-secondary">
              <div className="flex justify-between">
                <dt>Subtotal</dt>
                <dd className="font-mono text-ink">
                  {formatCurrency(order.subtotal, order.currency)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt>Shipping</dt>
                <dd className="font-mono text-pine">
                  {order.shippingTotal === 0
                    ? "Free"
                    : formatCurrency(order.shippingTotal, order.currency)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt>Tax</dt>
                <dd className="font-mono text-ink">
                  {formatCurrency(order.taxTotal, order.currency)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-linen pt-2.5 text-sm font-semibold text-ink">
                <dt>Grand Total</dt>
                <dd className="font-mono text-base">
                  {formatCurrency(order.grandTotal, order.currency)}
                </dd>
              </div>
            </dl>
          </section>

          {/* Status History Timeline */}
          <section className="rounded-3xl border border-linen bg-white p-6">
            <div className="flex items-center gap-2 border-b border-linen pb-3">
              <Clock className="h-4 w-4 text-pine" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-ink">
                Order Status History
              </h2>
            </div>

            <ol className="mt-4 space-y-3">
              {order.statusHistory.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-linen bg-surface/40 px-4 py-3 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={getOrderStatusBadgeVariant(entry.toStatus)}
                      >
                        {formatOrderStatusLabel(entry.toStatus)}
                      </Badge>
                      <span className="font-medium text-ink-muted capitalize">
                        by {entry.actorType}
                      </span>
                    </div>
                    {entry.reason ? (
                      <p className="mt-1 text-ink-secondary">{entry.reason}</p>
                    ) : null}
                  </div>
                  <time className="shrink-0 font-mono text-[11px] text-ink-muted">
                    {formatOrderDateTime(entry.createdAt)}
                  </time>
                </li>
              ))}
            </ol>
          </section>
        </div>

        {/* Right column: Delivery Address, Shipments & Simulated Payment / Refund */}
        <div className="space-y-6 lg:col-span-5">
          {/* Simulated Demo Payment & Refund Status */}
          <section className="rounded-3xl border border-linen bg-surface/65 p-6">
            <div className="flex items-center justify-between gap-2 border-b border-linen pb-3">
              <span className="inline-flex items-center gap-2 font-display text-lg font-semibold text-ink">
                <CreditCard className="h-4 w-4 text-pine" aria-hidden="true" />
                Payment &amp; Refund
              </span>
              <Badge variant="warm">Demo Activity</Badge>
            </div>

            <dl className="mt-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-ink-muted">Payment State</dt>
                <dd className="font-semibold text-ink">
                  {formatDisplayPaymentLabel(order.displayPaymentStatus)}
                </dd>
              </div>
              {order.payment?.providerPaymentId ? (
                <div className="flex justify-between">
                  <dt className="text-ink-muted">Demo Reference</dt>
                  <dd className="font-mono text-ink">
                    {order.payment.providerPaymentId}
                  </dd>
                </div>
              ) : null}
            </dl>

            {order.refund ? (
              <div
                className={`mt-4 rounded-2xl border p-4 text-xs ${
                  order.refund.status === "pending"
                    ? "border-[#e8d5b5] bg-[#fdf8ef] text-[#8a5a19]"
                    : "border-[#cfe0d4] bg-white text-pine"
                }`}
              >
                <p className="font-semibold">
                  {order.refund.status === "pending"
                    ? "Simulated Demo Refund Pending..."
                    : order.refund.status === "succeeded"
                      ? "Simulated Demo Refund Completed"
                      : "Simulated Demo Refund Failed"}
                </p>
                <p className="mt-1">
                  Amount:{" "}
                  <span className="font-mono font-semibold">
                    {formatCurrency(order.refund.amount, order.refund.currency)}
                  </span>
                </p>
                {order.refund.providerRefundId ? (
                  <p className="mt-1 font-mono text-[11px]">
                    Ref: {order.refund.providerRefundId}
                  </p>
                ) : null}
                {order.refund.completedAt ? (
                  <p className="mt-1 text-[11px]">
                    Completed: {formatOrderDateTime(order.refund.completedAt)}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px]">
                    Updating automatically after simulated refund processing delay...
                  </p>
                )}
              </div>
            ) : null}

            {order.payment?.id ? (
              <div className="mt-4 border-t border-linen pt-4">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={ledgerLoading}
                  onClick={async () => {
                    const token = await getAccessToken();
                    if (!token || !order.payment?.id) return;
                    setLedgerLoading(true);
                    try {
                      const ledger = await getCustomerPaymentLedger(
                        token,
                        order.payment.id
                      );
                      setPaymentLedger(ledger);
                    } catch (err) {
                      setErrorMessage(getApiErrorMessage(err));
                    } finally {
                      setLedgerLoading(false);
                    }
                  }}
                >
                  {ledgerLoading ? "Loading Ledger..." : "View Payment & Refund History"}
                </Button>

                {paymentLedger ? (
                  <div className="mt-3 space-y-2 rounded-2xl border border-linen bg-surface/50 p-3 text-xs">
                    <p className="font-semibold text-ink">
                      Refunds ({paymentLedger.refunds.length})
                    </p>
                    {paymentLedger.refunds.length === 0 ? (
                      <p className="text-ink-muted">No refunds recorded.</p>
                    ) : (
                      <ul className="space-y-1">
                        {paymentLedger.refunds.map((ref) => (
                          <li key={ref.id} className="flex justify-between gap-2">
                            <span>
                              {formatCurrency(ref.amount, ref.currency)} · {ref.status}
                            </span>
                            <span className="font-mono text-[11px] text-ink-muted">
                              {formatOrderDateTime(ref.createdAt)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}

            <p className="mt-4 flex items-start gap-1.5 text-[11px] text-ink-muted">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-pine" />
              {order.demoDisclaimer}
            </p>
          </section>

          {/* Shipping Address */}
          {order.shippingAddress ? (
            <section className="rounded-3xl border border-linen bg-white p-6">
              <div className="flex items-center gap-2 border-b border-linen pb-3">
                <MapPin className="h-4 w-4 text-pine" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-ink">
                  Delivery Address
                </h2>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-ink-secondary">
                <span className="font-semibold text-ink">
                  {order.shippingAddress.recipientName}
                </span>
                <br />
                {order.shippingAddress.line1}
                {order.shippingAddress.line2
                  ? `, ${order.shippingAddress.line2}`
                  : ""}
                <br />
                {order.shippingAddress.city}, {order.shippingAddress.state}{" "}
                {order.shippingAddress.postalCode} (
                {order.shippingAddress.countryCode})
                {order.shippingAddress.phone ? (
                  <>
                    <br />
                    <span className="font-mono">
                      {order.shippingAddress.phone}
                    </span>
                  </>
                ) : null}
              </p>
              {order.notes ? (
                <p className="mt-3 rounded-xl bg-surface/60 px-3 py-2 text-xs text-ink-secondary">
                  Note: {order.notes}
                </p>
              ) : null}
            </section>
          ) : null}

          {/* Shipment info if present */}
          {order.shipments.length > 0 ? (
            <section className="rounded-3xl border border-linen bg-white p-6">
              <div className="flex items-center gap-2 border-b border-linen pb-3">
                <Truck className="h-4 w-4 text-pine" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-ink">
                  Shipment Tracking
                </h2>
              </div>
              <div className="mt-3 space-y-2 text-xs text-ink-secondary">
                {order.shipments.map((sh) => (
                  <div
                    key={sh.id}
                    className="rounded-xl border border-linen bg-surface/40 p-3"
                  >
                    <p className="font-semibold text-ink capitalize">
                      Status: {sh.status.replace("_", " ")}
                    </p>
                    {sh.carrier ? <p>Carrier: {sh.carrier}</p> : null}
                    {sh.trackingNumber ? (
                      <p className="font-mono">Tracking: {sh.trackingNumber}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
