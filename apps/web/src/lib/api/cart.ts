import { apiClient } from "@/lib/api-client";
import type { ServerCartResponse } from "@/types/api";

export interface MergeGuestCartItemInput {
  variantId: string;
  quantity: number;
  expectedUnitPrice?: number;
}

export function getServerCart(
  accessToken: string,
  signal?: AbortSignal
): Promise<ServerCartResponse> {
  return apiClient.get<ServerCartResponse>("/cart", {
    accessToken,
    signal,
  });
}

export function addServerCartItem(
  accessToken: string,
  variantId: string,
  quantity: number
): Promise<ServerCartResponse> {
  return apiClient.post<ServerCartResponse>(
    "/cart/items",
    { variantId, quantity },
    {
      accessToken,
    }
  );
}

export function updateServerCartItem(
  accessToken: string,
  itemId: string,
  quantity: number
): Promise<ServerCartResponse> {
  return apiClient.patch<ServerCartResponse>(
    `/cart/items/${itemId}`,
    { quantity },
    {
      accessToken,
    }
  );
}

export function removeServerCartItem(
  accessToken: string,
  itemId: string
): Promise<ServerCartResponse> {
  return apiClient.delete<ServerCartResponse>(`/cart/items/${itemId}`, {
    accessToken,
  });
}

export function clearServerCart(
  accessToken: string,
  storeId?: string
): Promise<ServerCartResponse> {
  return apiClient.delete<ServerCartResponse>("/cart", {
    accessToken,
    query: storeId ? { storeId } : undefined,
  });
}

export function mergeGuestCart(
  accessToken: string,
  items: MergeGuestCartItemInput[]
): Promise<ServerCartResponse> {
  return apiClient.post<ServerCartResponse>(
    "/cart/merge",
    { items },
    {
      accessToken,
    }
  );
}
