import type { DisplayPaymentStatus, OrderStatus } from "@/types/api";

export function formatOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "confirmed":
      return "Confirmed";
    case "processing":
      return "Processing";
    case "shipped":
      return "Shipped";
    case "delivered":
      return "Delivered";
    case "cancelled":
      return "Cancelled";
    case "refunded":
      return "Refunded";
    default:
      return status;
  }
}

export function getOrderStatusBadgeVariant(
  status: OrderStatus
): "eco" | "warm" | "neutral" {
  switch (status) {
    case "confirmed":
    case "shipped":
    case "delivered":
      return "eco";
    case "pending":
    case "processing":
      return "warm";
    case "cancelled":
    case "refunded":
    default:
      return "neutral";
  }
}

export function formatDisplayPaymentLabel(status: DisplayPaymentStatus): string {
  switch (status) {
    case "successful":
      return "Demo Paid";
    case "pending":
      return "Demo Payment Pending";
    case "failed":
      return "Demo Payment Failed";
    case "refund_pending":
      return "Demo Refund Pending";
    case "refunded":
      return "Demo Refunded";
    case "partially_refunded":
      return "Demo Partially Refunded";
    case "unpaid":
    default:
      return "Unpaid";
  }
}

export function getPaymentBadgeVariant(
  status: DisplayPaymentStatus
): "eco" | "warm" | "neutral" {
  switch (status) {
    case "successful":
    case "refunded":
      return "eco";
    case "pending":
    case "refund_pending":
    case "partially_refunded":
      return "warm";
    case "failed":
    case "unpaid":
    default:
      return "neutral";
  }
}

export function formatOrderDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}
