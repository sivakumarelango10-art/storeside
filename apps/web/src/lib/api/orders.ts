import { apiClient } from "@/lib/api-client";
import type {
  CheckoutPreviewResponse,
  CheckoutSubmitResponse,
  OrderDetail,
  OrderStatus,
  OrderSummary,
  PaginationMeta,
  PaymentStatus,
  SubmitCheckoutInput,
} from "@/types/api";

export function previewCheckout(
  accessToken: string,
  storeId?: string,
  signal?: AbortSignal
): Promise<CheckoutPreviewResponse> {
  return apiClient.post<CheckoutPreviewResponse>("/checkout/preview", {
    accessToken,
    body: storeId ? { storeId } : {},
    signal,
  });
}

export function submitCheckout(
  accessToken: string,
  input: SubmitCheckoutInput
): Promise<CheckoutSubmitResponse> {
  return apiClient.post<CheckoutSubmitResponse>("/checkout", {
    accessToken,
    body: input,
  });
}

export function listCustomerOrders(
  accessToken: string,
  query: { page?: number; limit?: number; status?: OrderStatus } = {},
  signal?: AbortSignal
): Promise<{ items: OrderSummary[]; meta: PaginationMeta }> {
  return apiClient.getPaginated<OrderSummary>("/orders", {
    accessToken,
    query: { ...query },
    signal,
  });
}

export function getCustomerOrder(
  accessToken: string,
  orderId: string,
  signal?: AbortSignal
): Promise<OrderDetail> {
  return apiClient.get<OrderDetail>(`/orders/${orderId}`, {
    accessToken,
    signal,
  });
}

export function cancelCustomerOrder(
  accessToken: string,
  orderId: string,
  reason?: string
): Promise<OrderDetail> {
  return apiClient.post<OrderDetail>(`/orders/${orderId}/cancel`, {
    accessToken,
    body: reason ? { reason } : {},
  });
}

export function listSellerOrders(
  accessToken: string,
  storeId: string,
  query: {
    page?: number;
    limit?: number;
    status?: OrderStatus;
    paymentStatus?: PaymentStatus;
    q?: string;
  } = {},
  signal?: AbortSignal
): Promise<{ items: OrderSummary[]; meta: PaginationMeta }> {
  return apiClient.getPaginated<OrderSummary>(`/stores/${storeId}/orders`, {
    accessToken,
    query: { ...query },
    signal,
  });
}

export function getSellerOrder(
  accessToken: string,
  storeId: string,
  orderId: string,
  signal?: AbortSignal
): Promise<OrderDetail> {
  return apiClient.get<OrderDetail>(`/stores/${storeId}/orders/${orderId}`, {
    accessToken,
    signal,
  });
}

export function updateSellerOrderStatus(
  accessToken: string,
  storeId: string,
  orderId: string,
  input: {
    status: OrderStatus;
    reason?: string;
    carrier?: string;
    trackingNumber?: string;
  }
): Promise<OrderDetail> {
  return apiClient.patch<OrderDetail>(
    `/stores/${storeId}/orders/${orderId}/status`,
    {
      accessToken,
      body: input,
    }
  );
}

export function cancelSellerOrder(
  accessToken: string,
  storeId: string,
  orderId: string,
  reason?: string
): Promise<OrderDetail> {
  return apiClient.post<OrderDetail>(
    `/stores/${storeId}/orders/${orderId}/cancel`,
    {
      accessToken,
      body: reason ? { reason } : {},
    }
  );
}
