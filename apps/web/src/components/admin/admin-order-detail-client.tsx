"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, CreditCard, MapPin, ShieldAlert, User } from "lucide-react";
import { useAdmin } from "@/components/providers/admin-provider";
import { formatAdminTimestamp } from "@/lib/admin";
import { formatCurrencyFromCents } from "@/lib/format";

export function AdminOrderDetailLoader({
  orderReference,
}: {
  orderReference: string;
}) {
  const { crossSellerOrders } = useAdmin();
  const entry = crossSellerOrders.find(
    (item) => item.order.orderReference === orderReference,
  );

  if (!entry) {
    return (
      <div className="rounded-3xl border border-zinc-200 bg-white p-8 text-center shadow-xs">
        <h1 className="font-display text-xl font-semibold text-zinc-950">
          Demo Order {orderReference} Not Found
        </h1>
        <p className="mt-2 text-sm text-zinc-600">
          This order reference is not present in the current browser&apos;s demo
          order history.
        </p>
        <div className="mt-5">
          <Link
            href="/admin/orders"
            className="inline-flex h-10 items-center rounded-full bg-zinc-950 px-5 text-xs font-medium text-white hover:bg-zinc-800"
          >
            Back to Orders
          </Link>
        </div>
      </div>
    );
  }

  const { order, sellersInvolved } = entry;
  const addr = order.deliveryAddress;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
        <div>
          <Link
            href="/admin/orders"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Platform Orders
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-semibold text-zinc-950">
              Order {order.orderReference}
            </h1>
            <span className="rounded-full bg-zinc-950 px-2.5 py-0.5 text-xs font-medium text-white">
              {order.status}
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-500">
            Created {formatAdminTimestamp(order.createdAt)} UTC · Sellers:{" "}
            {sellersInvolved.join(", ")}
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700">
          <ShieldAlert className="h-3.5 w-3.5" />
          Demo Order (Not a Real Transaction)
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Order Items Across Sellers */}
        <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs lg:col-span-2">
          <h2 className="font-display text-lg font-semibold text-zinc-950">
            Order Line Items ({entry.totalUnits} units)
          </h2>

          <div className="mt-4 divide-y divide-zinc-100">
            {order.items.map((item) => (
              <div
                key={`${item.productId}-${item.storeName}`}
                className="flex flex-wrap items-center justify-between gap-4 py-4"
              >
                <div className="flex items-center gap-3">
                  <Image
                    src={item.imageSrc}
                    alt={item.imageAlt}
                    width={52}
                    height={52}
                    unoptimized={!item.imageSrc.startsWith("/")}
                    className="h-13 w-13 shrink-0 rounded-xl border border-zinc-200 object-cover"
                  />
                  <div>
                    <p className="font-medium text-zinc-950">{item.name}</p>
                    <p className="text-xs text-zinc-500">
                      Seller: <strong>{item.storeName}</strong> · Qty{" "}
                      {item.quantity} &times;{" "}
                      {formatCurrencyFromCents(item.unitPriceCents)}
                    </p>
                  </div>
                </div>
                <p className="font-mono text-sm font-semibold text-zinc-950">
                  {formatCurrencyFromCents(item.lineTotalCents)}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-1.5 border-t border-zinc-200 pt-4 text-xs text-zinc-600">
            <div className="flex justify-between">
              <span>Items Subtotal</span>
              <span className="font-mono">
                {formatCurrencyFromCents(order.totals.itemSubtotalCents)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Shipping</span>
              <span className="font-mono">
                {formatCurrencyFromCents(order.totals.shippingFeeCents)}
              </span>
            </div>
            <div className="flex justify-between pt-2 text-sm font-semibold text-zinc-950">
              <span>Demo Order Total</span>
              <span className="font-mono">
                {formatCurrencyFromCents(order.totals.payableTotalCents)}
              </span>
            </div>
          </div>
        </section>

        {/* Customer, Address & Payment */}
        <aside className="space-y-5">
          <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
            <h2 className="font-display text-base font-semibold text-zinc-950">
              Customer Details
            </h2>
            <div className="mt-4 space-y-3 text-xs text-zinc-600">
              <div className="flex items-start gap-2.5">
                <User className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                <div>
                  <p className="font-semibold text-zinc-950">
                    {order.customer.fullName}
                  </p>
                  <p>{order.customer.email}</p>
                  <p>{order.customer.mobileNumber}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                <p>
                  {addr.houseDetails}, {addr.street}, {addr.city}, {addr.state}{" "}
                  {addr.pinCode}
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                <p>{order.paymentMethodLabel}</p>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
