"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Info, MapPin, User } from "lucide-react";
import { useSeller } from "@/components/providers/seller-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SELLER_ORDER_STATUS_OPTIONS } from "@/data/seller";
import { formatCurrencyFromCents } from "@/lib/format";
import { getSellerOrderStatusBadgeVariant } from "@/lib/seller";
import type { SellerFilteredOrder, SellerOrderStatus } from "@/types/seller";

function SellerOrderDetailView({ order }: { order: SellerFilteredOrder }) {
  const { activeStore, updateSellerOrderStatus } = useSeller();
  const [selectedStatus, setSelectedStatus] = React.useState<SellerOrderStatus>(
    order.status,
  );
  const [statusSavedMsg, setStatusSavedMsg] = React.useState<string | null>(
    null,
  );

  const handleUpdateStatus = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    updateSellerOrderStatus(order.orderReference, selectedStatus);
    setStatusSavedMsg(
      `Demo fulfillment status updated to "${selectedStatus}" locally.`,
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-linen bg-white p-6 shadow-xs">
        <div>
          <Link
            href="/seller/orders"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-pine hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Orders
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-semibold text-ink">
              Order {order.orderReference}
            </h1>
            <Badge variant={getSellerOrderStatusBadgeVariant(order.status)}>
              {order.status}
            </Badge>
            {order.isSampleOrder && (
              <Badge variant="neutral">Sample Demo Order</Badge>
            )}
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Placed{" "}
            {new Date(order.createdAt).toLocaleString("en-US", {
              dateStyle: "medium",
              timeStyle: "short",
              timeZone: "UTC",
            })}{" "}
            · {order.paymentMethodLabel}
          </p>
        </div>

        <Badge variant="neutral">Demo-Only Order View</Badge>
      </div>

      {order.isMixedSellerOrder && (
        <div className="flex items-start gap-3 rounded-2xl border border-linen bg-surface p-4 text-xs text-ink-secondary">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-pine" />
          <p>
            <strong>Mixed-Seller Customer Order:</strong> This checkout order
            includes {order.totalOrderItemsCount} total items across multiple
            independent stores. Below are only the{" "}
            <strong>{order.sellerItemCount} items</strong> owned by{" "}
            <strong>{activeStore.name}</strong>.
          </p>
        </div>
      )}

      {statusSavedMsg && (
        <div className="flex items-center gap-2 rounded-2xl border border-linen bg-surface-sage/80 px-4 py-3 text-sm font-medium text-pine">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusSavedMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Line Items */}
        <section className="rounded-3xl border border-linen bg-white p-6 shadow-xs lg:col-span-2">
          <h2 className="font-display text-lg font-semibold text-ink">
            {activeStore.name} Line Items
          </h2>

          <div className="mt-4 divide-y divide-linen">
            {order.sellerItems.map((item) => (
              <div
                key={item.productId}
                className="flex flex-wrap items-center justify-between gap-4 py-4"
              >
                <div className="flex items-center gap-3">
                  <Image
                    src={item.imageSrc}
                    alt={item.imageAlt}
                    width={56}
                    height={56}
                    unoptimized={!item.imageSrc.startsWith("/")}
                    className="h-14 w-14 shrink-0 rounded-xl border border-linen object-cover"
                  />
                  <div>
                    <p className="font-medium text-ink">{item.name}</p>
                    <p className="font-mono text-xs text-ink-muted">
                      SKU: {item.sku} · Qty: {item.quantity} &times;{" "}
                      {formatCurrencyFromCents(item.unitPriceCents)}
                    </p>
                  </div>
                </div>
                <p className="font-mono text-sm font-semibold text-ink">
                  {formatCurrencyFromCents(item.lineTotalCents)}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-linen pt-4">
            <span className="text-sm font-medium text-ink-secondary">
              {activeStore.name} Subtotal
            </span>
            <span className="font-mono text-lg font-semibold text-ink">
              {formatCurrencyFromCents(order.sellerSubtotalCents)}
            </span>
          </div>
        </section>

        {/* Fulfillment & Customer Sidebar */}
        <div className="space-y-6">
          <section className="rounded-3xl border border-linen bg-white p-6 shadow-xs">
            <h2 className="font-display text-base font-semibold text-ink">
              Demo Fulfillment Status
            </h2>
            <p className="mt-1 text-xs text-ink-muted">
              Update fulfillment stage locally for this demo workspace.
            </p>

            <form onSubmit={handleUpdateStatus} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="seller-order-status-select"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  Order Status
                </label>
                <select
                  id="seller-order-status-select"
                  value={selectedStatus}
                  onChange={(e) => {
                    setSelectedStatus(e.target.value as SellerOrderStatus);
                    setStatusSavedMsg(null);
                  }}
                  className="h-11 w-full rounded-xl border border-linen bg-white px-3.5 text-sm text-ink focus:border-pine focus:outline-none"
                >
                  {SELLER_ORDER_STATUS_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>

              <Button type="submit" className="w-full">
                Update Demo Status
              </Button>
            </form>
          </section>

          <section className="rounded-3xl border border-linen bg-white p-6 shadow-xs">
            <h2 className="font-display text-base font-semibold text-ink">
              Customer &amp; Delivery
            </h2>
            <div className="mt-4 space-y-3 text-xs text-ink-secondary">
              <div className="flex items-start gap-2.5">
                <User className="mt-0.5 h-4 w-4 shrink-0 text-pine" />
                <div>
                  <p className="font-semibold text-ink">
                    {order.customerName}
                  </p>
                  <p>{order.customerEmail}</p>
                  <p>{order.customerPhone}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-pine" />
                <p>{order.shippingSummary}</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export function SellerOrderDetailLoader({
  orderReference,
}: {
  orderReference: string;
}) {
  const { activeStore, getSellerOrderByReference } = useSeller();
  const order = getSellerOrderByReference(orderReference);

  if (!order) {
    return (
      <div className="rounded-3xl border border-linen bg-white p-8 text-center shadow-xs">
        <h1 className="font-display text-xl font-semibold text-ink">
          Order {orderReference} not found for {activeStore.name}
        </h1>
        <p className="mt-2 text-sm text-ink-secondary">
          This order does not contain any products owned by {activeStore.name}.
          Try switching demo stores or returning to your orders list.
        </p>
        <div className="mt-5">
          <Link
            href="/seller/orders"
            className="inline-flex h-10 items-center rounded-full bg-pine px-5 text-sm font-medium text-white hover:bg-pine-hover"
          >
            Back to Orders
          </Link>
        </div>
      </div>
    );
  }

  return (
    <SellerOrderDetailView
      key={`${order.storeSlug}-${order.orderReference}`}
      order={order}
    />
  );
}
