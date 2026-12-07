"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Loader2,
  MapPin,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  Truck,
} from "lucide-react";
import { getAdminApiErrorMessage } from "@/lib/api-client";
import {
  getSellerOrder,
  listSellerOrders,
  updateSellerOrderStatus,
} from "@/lib/api/orders";
import {
  createMerchantOrderRefund,
  getMerchantPaymentLedger,
} from "@/lib/api/payments";
import { formatCurrency } from "@/lib/format";
import {
  formatDisplayPaymentLabel,
  formatOrderDateTime,
  formatOrderStatusLabel,
  getOrderStatusBadgeVariant,
  getPaymentBadgeVariant,
} from "@/lib/order-ui";
import type {
  OrderDetail,
  OrderStatus,
  OrderSummary,
  PaginationMeta,
  PaymentRecordWithLedger,
} from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface SellerOrdersPanelProps {
  storeId: string;
  storeName: string;
  canReadOrders: boolean;
  canWriteOrders: boolean;
  getAccessToken: () => Promise<string | null>;
}

const ORDER_FILTER_TABS: Array<{ value: OrderStatus | "all"; label: string }> = [
  { value: "all", label: "All Orders" },
  { value: "pending", label: "Pending" },
  { value: "confirmed", label: "Confirmed" },
  { value: "processing", label: "Processing" },
  { value: "shipped", label: "Shipped" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
  { value: "refunded", label: "Refunded" },
];

export function SellerOrdersPanel({
  storeId,
  storeName,
  canReadOrders,
  canWriteOrders,
  getAccessToken,
}: SellerOrdersPanelProps) {
  const [orders, setOrders] = React.useState<OrderSummary[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 0,
  });
  const [statusFilter, setStatusFilter] = React.useState<OrderStatus | "all">(
    "all"
  );
  const [searchTerm, setSearchTerm] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [selectedOrderId, setSelectedOrderId] = React.useState<string | null>(
    null
  );
  const [detail, setDetail] = React.useState<OrderDetail | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);

  const [transitionNote, setTransitionNote] = React.useState("");
  const [carrier, setCarrier] = React.useState("");
  const [trackingNumber, setTrackingNumber] = React.useState("");
  const [updatingStatus, setUpdatingStatus] = React.useState(false);

  const [paymentLedger, setPaymentLedger] =
    React.useState<PaymentRecordWithLedger | null>(null);
  const [ledgerLoading, setLedgerLoading] = React.useState(false);
  const [refundOpen, setRefundOpen] = React.useState(false);
  const [refundAmount, setRefundAmount] = React.useState("");
  const [refundReason, setRefundReason] = React.useState("");
  const [refunding, setRefunding] = React.useState(false);

  React.useEffect(() => {
    if (!storeId || !canReadOrders) return;
    let active = true;
    const controller = new AbortController();

    void Promise.resolve().then(async () => {
      if (!active) return;
      const token = await getAccessToken();
      if (!active || !token) return;
      setLoading(true);
      setErrorMessage(null);
      try {
        const res = await listSellerOrders(
          token,
          storeId,
          {
            page,
            limit: 10,
            ...(statusFilter !== "all" ? { status: statusFilter } : {}),
            ...(searchTerm.trim() ? { q: searchTerm.trim() } : {}),
          },
          controller.signal
        );
        if (!active) return;
        setOrders(res.items);
        setMeta(res.meta);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getAdminApiErrorMessage(error));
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
  }, [
    storeId,
    canReadOrders,
    page,
    statusFilter,
    searchTerm,
    reloadNonce,
    getAccessToken,
  ]);

  React.useEffect(() => {
    if (!selectedOrderId || !storeId || !canReadOrders) return;
    let active = true;
    const controller = new AbortController();

    void Promise.resolve().then(async () => {
      if (!active) return;
      const token = await getAccessToken();
      if (!active || !token) return;
      setDetailLoading(true);
      try {
        const d = await getSellerOrder(
          token,
          storeId,
          selectedOrderId,
          controller.signal
        );
        if (!active) return;
        setDetail(d);
        setPaymentLedger(null);
        setRefundOpen(false);
        setRefundAmount(String(d.grandTotal));
        setRefundReason("");
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getAdminApiErrorMessage(error));
        }
      } finally {
        if (active) {
          setDetailLoading(false);
        }
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedOrderId, storeId, canReadOrders, reloadNonce, getAccessToken]);

  const handleTransition = async (nextStatus: OrderStatus) => {
    if (!detail || !canWriteOrders || updatingStatus) return;
    const token = await getAccessToken();
    if (!token) return;

    setUpdatingStatus(true);
    setErrorMessage(null);
    setNotice(null);
    try {
      const updated = await updateSellerOrderStatus(token, storeId, detail.id, {
        status: nextStatus,
        ...(transitionNote.trim() ? { reason: transitionNote.trim() } : {}),
        ...(nextStatus === "shipped" && carrier.trim()
          ? { carrier: carrier.trim() }
          : {}),
        ...(nextStatus === "shipped" && trackingNumber.trim()
          ? { trackingNumber: trackingNumber.trim() }
          : {}),
      });
      setDetail(updated);
      setTransitionNote("");
      setCarrier("");
      setTrackingNumber("");
      setNotice(
        updated.status === "cancelled" && updated.refund?.status === "pending"
          ? `Order ${updated.orderNumber} cancelled, stock restored, and demo refund initiated (Pending).`
          : `Order ${updated.orderNumber} updated to ${formatOrderStatusLabel(updated.status)}.`
      );
      setReloadNonce((n) => n + 1);
    } catch (error) {
      setErrorMessage(getAdminApiErrorMessage(error));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleLoadPaymentLedger = async () => {
    if (!detail?.payment?.id || ledgerLoading) return;
    const token = await getAccessToken();
    if (!token) return;
    setLedgerLoading(true);
    setErrorMessage(null);
    try {
      const ledger = await getMerchantPaymentLedger(
        token,
        storeId,
        detail.payment.id
      );
      setPaymentLedger(ledger);
    } catch (error) {
      setErrorMessage(getAdminApiErrorMessage(error));
    } finally {
      setLedgerLoading(false);
    }
  };

  const handleCreateRefund = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (!detail || !canWriteOrders || refunding) return;
    const parsedAmount = Number(refundAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMessage("Enter a valid positive refund amount.");
      return;
    }

    const token = await getAccessToken();
    if (!token) return;

    const idempotencyKey =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `mref_${crypto.randomUUID()}`
        : `mref_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    setRefunding(true);
    setErrorMessage(null);
    setNotice(null);
    try {
      const res = await createMerchantOrderRefund(token, storeId, detail.id, {
        ...(detail.payment?.id ? { paymentId: detail.payment.id } : {}),
        amount: parsedAmount,
        currency: detail.currency,
        idempotencyKey,
        ...(refundReason.trim() ? { reason: refundReason.trim() } : {}),
      });
      setRefundOpen(false);
      setRefundReason("");
      setNotice(
        `Refund of ${formatCurrency(res.refund.amount, res.refund.currency)} recorded (${res.refund.status}).`
      );
      if (detail.payment?.id) {
        const refreshedLedger = await getMerchantPaymentLedger(
          token,
          storeId,
          detail.payment.id
        );
        setPaymentLedger(refreshedLedger);
      }
      setReloadNonce((n) => n + 1);
    } catch (error) {
      setErrorMessage(getAdminApiErrorMessage(error));
    } finally {
      setRefunding(false);
    }
  };

  if (!canReadOrders) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] p-6 text-sm text-[#9a3b29]"
      >
        Your role in {storeName} does not include order read permissions (`orders:read`).
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {notice ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {errorMessage}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : null}

      <section className="rounded-3xl border border-linen bg-white p-6 shadow-xs">
        <div className="flex flex-col justify-between gap-4 border-b border-linen pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-xl font-semibold text-ink">
              Store Orders ({meta.total})
            </h2>
            <p className="text-xs text-ink-muted">
              Fulfill, track, and manage cancellations strictly within {storeName}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh Orders
          </Button>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <Input
              placeholder="Search order #, recipient, SKU..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-full pl-9"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {ORDER_FILTER_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.value);
                  setPage(1);
                }}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  statusFilter === tab.value
                    ? "bg-pine text-white"
                    : "bg-surface text-ink-secondary hover:bg-surface-muted"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="mt-5 space-y-3">
            {[1, 2, 3].map((slot) => (
              <div
                key={slot}
                className="h-20 animate-pulse rounded-2xl bg-surface-muted"
              />
            ))}
          </div>
        ) : orders.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-linen bg-surface/60 p-10 text-center">
            <Package className="mx-auto h-8 w-8 text-ink-muted" aria-hidden="true" />
            <p className="mt-3 font-display text-lg font-semibold text-ink">
              No store orders match this filter
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              Customer orders placed for {storeName} will appear here immediately.
            </p>
          </div>
        ) : (
          <>
            <ul className="mt-5 space-y-3">
              {orders.map((ord) => {
                const isSelected = selectedOrderId === ord.id;
                return (
                  <li
                    key={ord.id}
                    className={`flex flex-col justify-between gap-4 rounded-2xl border p-4 transition-colors sm:flex-row sm:items-center ${
                      isSelected
                        ? "border-pine bg-surface-sage/45"
                        : "border-linen bg-surface/40"
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-ink">
                          {ord.orderNumber}
                        </span>
                        <Badge variant={getOrderStatusBadgeVariant(ord.status)}>
                          {formatOrderStatusLabel(ord.status)}
                        </Badge>
                        <Badge
                          variant={getPaymentBadgeVariant(
                            ord.displayPaymentStatus
                          )}
                        >
                          {formatDisplayPaymentLabel(ord.displayPaymentStatus)}
                        </Badge>
                      </div>
                      <p className="mt-1 font-mono text-xs text-ink-muted">
                        {ord.itemCount} {ord.itemCount === 1 ? "item" : "items"} ·{" "}
                        {formatCurrency(ord.grandTotal, ord.currency)} ·{" "}
                        {formatOrderDateTime(ord.placedAt)}
                      </p>
                    </div>

                    <Button
                      size="sm"
                      variant={isSelected ? "primary" : "outline"}
                      onClick={() => {
                        if (isSelected) {
                          setSelectedOrderId(null);
                          setDetail(null);
                        } else {
                          setSelectedOrderId(ord.id);
                        }
                      }}
                    >
                      {isSelected ? "Close Details" : "Inspect & Fulfill"}
                    </Button>
                  </li>
                );
              })}
            </ul>

            {meta.totalPages > 1 ? (
              <nav
                aria-label="Store orders pagination"
                className="mt-6 flex items-center justify-between border-t border-linen pt-4"
              >
                <Button
                  size="sm"
                  variant="outline"
                  disabled={meta.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Previous
                </Button>
                <span className="font-mono text-xs text-ink-secondary">
                  Page {meta.page} of {meta.totalPages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={meta.page >= meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </nav>
            ) : null}
          </>
        )}
      </section>

      {selectedOrderId ? (
        <section className="rounded-3xl border border-[#cfe0d4] bg-white p-6 shadow-xs">
          {detailLoading || !detail || detail.id !== selectedOrderId ? (
            <div className="h-48 animate-pulse rounded-2xl bg-surface-muted" />
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linen pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-lg font-semibold text-ink">
                      {detail.orderNumber}
                    </span>
                    <Badge variant={getOrderStatusBadgeVariant(detail.status)}>
                      {formatOrderStatusLabel(detail.status)}
                    </Badge>
                    <Badge
                      variant={getPaymentBadgeVariant(
                        detail.displayPaymentStatus
                      )}
                    >
                      {formatDisplayPaymentLabel(detail.displayPaymentStatus)}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">
                    Placed {formatOrderDateTime(detail.placedAt)}
                  </p>
                </div>

                <p className="font-mono text-xl font-semibold text-ink">
                  {formatCurrency(detail.grandTotal, detail.currency)}
                </p>
              </div>

              <div className="grid gap-6 lg:grid-cols-12">
                {/* Order items */}
                <div className="space-y-4 lg:col-span-7">
                  <h3 className="flex items-center gap-2 font-display text-base font-semibold text-ink">
                    <Package className="h-4 w-4 text-pine" aria-hidden="true" />
                    Order Items
                  </h3>
                  <ul className="divide-y divide-linen rounded-2xl border border-linen bg-surface/40 px-4">
                    {detail.items.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-3 py-3 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-ink">
                            {item.productTitle}
                          </p>
                          <p className="text-ink-muted">
                            {item.variantTitle} · SKU {item.sku} · Qty{" "}
                            {item.quantity} ×{" "}
                            {formatCurrency(item.unitPrice, detail.currency)}
                          </p>
                        </div>
                        <span className="font-mono font-semibold text-ink">
                          {formatCurrency(item.lineTotal, detail.currency)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <h3 className="flex items-center gap-2 pt-2 font-display text-base font-semibold text-ink">
                    <Clock className="h-4 w-4 text-pine" aria-hidden="true" />
                    Status History
                  </h3>
                  <ol className="space-y-2">
                    {detail.statusHistory.map((h) => (
                      <li
                        key={h.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-linen px-3.5 py-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-ink">
                            {formatOrderStatusLabel(h.toStatus)}
                          </span>{" "}
                          <span className="text-ink-muted">
                            ({h.actorType})
                          </span>
                          {h.reason ? (
                            <p className="text-ink-secondary">{h.reason}</p>
                          ) : null}
                        </div>
                        <time className="font-mono text-[11px] text-ink-muted">
                          {formatOrderDateTime(h.createdAt)}
                        </time>
                      </li>
                    ))}
                  </ol>
                </div>

                {/* Fulfillment shipping info & status transitions */}
                <div className="space-y-4 lg:col-span-5">
                  {detail.shippingAddress ? (
                    <div className="rounded-2xl border border-linen bg-surface/50 p-4">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink uppercase">
                        <MapPin className="h-3.5 w-3.5 text-pine" />
                        Fulfillment Delivery Info
                      </h3>
                      <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                        <span className="font-semibold text-ink">
                          {detail.shippingAddress.recipientName}
                        </span>
                        <br />
                        {detail.shippingAddress.line1}
                        {detail.shippingAddress.line2
                          ? `, ${detail.shippingAddress.line2}`
                          : ""}
                        <br />
                        {detail.shippingAddress.city},{" "}
                        {detail.shippingAddress.state}{" "}
                        {detail.shippingAddress.postalCode} (
                        {detail.shippingAddress.countryCode})
                        {detail.shippingAddress.phone ? (
                          <>
                            <br />
                            <span className="font-mono">
                              {detail.shippingAddress.phone}
                            </span>
                          </>
                        ) : null}
                      </p>
                      {detail.notes ? (
                        <p className="mt-2 rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-ink-secondary">
                          Customer note: {detail.notes}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="rounded-2xl border border-linen bg-surface/50 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 font-semibold text-ink uppercase">
                        <CreditCard className="h-3.5 w-3.5 text-pine" />
                        Payment &amp; Refund Status
                      </h3>
                      {detail.payment?.id ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={ledgerLoading}
                          onClick={() => void handleLoadPaymentLedger()}
                        >
                          {ledgerLoading ? "Loading..." : "View Ledger"}
                        </Button>
                      ) : null}
                    </div>
                    <p className="mt-2 font-semibold text-ink">
                      {formatDisplayPaymentLabel(detail.displayPaymentStatus)}
                      {detail.payment?.provider ? (
                        <span className="ml-2 font-mono text-[11px] font-normal text-ink-muted uppercase">
                          ({detail.payment.provider})
                        </span>
                      ) : null}
                    </p>
                    {detail.refund ? (
                      <p className="mt-1 text-ink-secondary">
                        Refund status:{" "}
                        <span className="font-semibold">
                          {detail.refund.status}
                        </span>{" "}
                        ({formatCurrency(detail.refund.amount, detail.currency)}
                        )
                        {detail.refund.completedAt
                          ? ` · ${formatOrderDateTime(detail.refund.completedAt)}`
                          : " · processing"}
                      </p>
                    ) : null}

                    {paymentLedger ? (
                      <div className="mt-3 space-y-2 border-t border-linen pt-3">
                        <p className="font-semibold text-ink">
                          Refund History ({paymentLedger.refunds.length})
                        </p>
                        {paymentLedger.refunds.length === 0 ? (
                          <p className="text-ink-muted">No refunds issued.</p>
                        ) : (
                          <ul className="space-y-1.5">
                            {paymentLedger.refunds.map((ref) => (
                              <li
                                key={ref.id}
                                className="flex items-center justify-between rounded-xl bg-white px-2.5 py-1.5"
                              >
                                <span>
                                  <span className="font-mono font-semibold text-ink">
                                    {formatCurrency(ref.amount, ref.currency)}
                                  </span>{" "}
                                  · {ref.status}
                                  {ref.reason ? ` (${ref.reason})` : ""}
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

                    {canWriteOrders &&
                    (detail.paymentStatus === "paid" ||
                      detail.paymentStatus === "partially_refunded") ? (
                      <div className="mt-3 border-t border-linen pt-3">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setRefundOpen((open) => !open)}
                        >
                          {refundOpen ? "Cancel Refund Form" : "Issue Refund"}
                        </Button>

                        {refundOpen ? (
                          <form
                            onSubmit={handleCreateRefund}
                            noValidate
                            className="mt-3 space-y-2"
                          >
                            <Input
                              type="number"
                              step="0.01"
                              min="0.01"
                              required
                              value={refundAmount}
                              onChange={(e) => setRefundAmount(e.target.value)}
                              placeholder={`Amount (${detail.currency})`}
                              className="h-9 bg-white font-mono text-xs"
                            />
                            <Input
                              value={refundReason}
                              onChange={(e) => setRefundReason(e.target.value)}
                              placeholder="Reason (optional)"
                              className="h-9 bg-white text-xs"
                            />
                            <Button
                              type="submit"
                              size="sm"
                              disabled={refunding}
                            >
                              {refunding
                                ? "Submitting Refund..."
                                : "Confirm Merchant Refund"}
                            </Button>
                          </form>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {canWriteOrders && detail.allowedNextStatuses.length > 0 ? (
                    <div className="space-y-3 rounded-2xl border border-[#cfe0d4] bg-surface-sage/35 p-4">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-pine uppercase">
                        <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                        Update Order Status
                      </h3>

                      <Input
                        placeholder="Optional status note / cancellation reason"
                        value={transitionNote}
                        onChange={(e) => setTransitionNote(e.target.value)}
                        className="h-9 bg-white text-xs"
                      />

                      {detail.allowedNextStatuses.includes("shipped") ? (
                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            placeholder="Carrier (optional)"
                            value={carrier}
                            onChange={(e) => setCarrier(e.target.value)}
                            className="h-9 bg-white text-xs"
                          />
                          <Input
                            placeholder="Tracking # (optional)"
                            value={trackingNumber}
                            onChange={(e) => setTrackingNumber(e.target.value)}
                            className="h-9 bg-white font-mono text-xs"
                          />
                        </div>
                      ) : null}

                      <div className="flex flex-wrap gap-2">
                        {detail.allowedNextStatuses.map((nextSt) => (
                          <Button
                            key={nextSt}
                            size="sm"
                            variant={
                              nextSt === "cancelled" ? "outline" : "primary"
                            }
                            disabled={updatingStatus}
                            onClick={() => void handleTransition(nextSt)}
                            className={
                              nextSt === "cancelled"
                                ? "border-[#e6cbc4] text-[#9a3b29] hover:bg-[#fdf7f5]"
                                : ""
                            }
                          >
                            {updatingStatus ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : null}
                            Mark {formatOrderStatusLabel(nextSt)}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
