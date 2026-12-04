"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  PackageCheck,
  RotateCcw,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { getApiErrorMessage } from "@/lib/api-client";
import { listCustomerOrders } from "@/lib/api/orders";
import { formatCurrency } from "@/lib/format";
import {
  formatDisplayPaymentLabel,
  formatOrderDateTime,
  formatOrderStatusLabel,
  getOrderStatusBadgeVariant,
  getPaymentBadgeVariant,
} from "@/lib/order-ui";
import type { OrderStatus, OrderSummary, PaginationMeta } from "@/types/api";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const STATUS_FILTERS: Array<{ value: OrderStatus | "all"; label: string }> = [
  { value: "all", label: "All Orders" },
  { value: "confirmed", label: "Confirmed" },
  { value: "processing", label: "Processing" },
  { value: "shipped", label: "Shipped" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
  { value: "refunded", label: "Refunded" },
];

export function CustomerOrdersClient() {
  const router = useRouter();
  const { isLoading: isAuthLoading, isAuthenticated, profile, getAccessToken } =
    useAuth();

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
  const [page, setPage] = React.useState(1);
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  React.useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      router.replace("/login?next=/account/orders");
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
        const res = await listCustomerOrders(
          token,
          {
            page,
            limit: 10,
            ...(statusFilter !== "all" ? { status: statusFilter } : {}),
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
  }, [isAuthenticated, profile?.id, page, statusFilter, reloadNonce, getAccessToken]);

  if (isAuthLoading || !isAuthenticated) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="h-48 animate-pulse rounded-3xl bg-surface-muted" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Account", href: "/account" },
          { label: "Order History" },
        ]}
      />

      <div className="flex flex-col justify-between gap-4 border-b border-linen pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            Your Order History
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            Track order fulfillment, simulated demo payments, and refund progress.
          </p>
        </div>

        <Link
          href="/products"
          className="inline-flex h-10 items-center justify-center rounded-full bg-pine px-5 text-xs font-semibold text-white hover:bg-pine-hover"
        >
          Shop Storefront
        </Link>
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        {STATUS_FILTERS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => {
              setStatusFilter(opt.value);
              setPage(1);
            }}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              statusFilter === opt.value
                ? "bg-pine text-white"
                : "bg-surface text-ink-secondary hover:bg-surface-muted"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="mt-6 flex items-center justify-between gap-3 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-sm text-[#9a3b29]"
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

      {loading ? (
        <div className="mt-6 space-y-4">
          {[1, 2, 3].map((slot) => (
            <div
              key={slot}
              className="h-28 animate-pulse rounded-2xl bg-surface-muted"
            />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="mt-8 rounded-3xl border border-dashed border-linen bg-surface/60 p-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-surface-sage text-pine">
            <PackageCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-ink">
            No orders found
          </h2>
          <p className="mt-1.5 text-xs text-ink-secondary">
            {statusFilter === "all"
              ? "You have not placed any StoreSide demo orders yet."
              : `No orders match status "${statusFilter}".`}
          </p>
        </div>
      ) : (
        <>
          <ul className="mt-6 space-y-4">
            {orders.map((order) => (
              <li
                key={order.id}
                className="rounded-2xl border border-linen bg-white p-5 transition-shadow hover:shadow-xs"
              >
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-ink">
                        {order.orderNumber}
                      </span>
                      <Badge variant={getOrderStatusBadgeVariant(order.status)}>
                        {formatOrderStatusLabel(order.status)}
                      </Badge>
                      <Badge
                        variant={getPaymentBadgeVariant(
                          order.displayPaymentStatus
                        )}
                      >
                        {formatDisplayPaymentLabel(order.displayPaymentStatus)}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-ink-secondary">
                      Store: <span className="font-medium text-ink">{order.storeName}</span> · Placed{" "}
                      {formatOrderDateTime(order.placedAt)}
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      {order.itemsPreview
                        .map((i) => `${i.productTitle} (×${i.quantity})`)
                        .join(", ")}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end">
                    <p className="font-mono text-base font-semibold text-ink">
                      {formatCurrency(order.grandTotal, order.currency)}
                    </p>
                    <Link
                      href={`/account/orders/${order.id}`}
                      className="inline-flex h-9 items-center justify-center rounded-full border border-[#cfe0d4] bg-surface-sage px-4 text-xs font-semibold text-pine hover:bg-[#dce8df]"
                    >
                      View Details
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {meta.totalPages > 1 ? (
            <nav
              aria-label="Orders pagination"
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
    </div>
  );
}
