import { apiClient } from "@/lib/api-client";
import type {
  CreateStoreInput,
  ListStoresQuery,
  PaginationMeta,
  StoreSummary,
  UpdateStoreInput,
} from "@/types/api";

/**
 * Lists non-archived stores where the authenticated user holds an active membership.
 */
export function listMyStores(
  accessToken: string,
  query: ListStoresQuery = {},
  signal?: AbortSignal
): Promise<{ items: StoreSummary[]; meta: PaginationMeta }> {
  return apiClient.getPaginated<StoreSummary>("/stores", {
    accessToken,
    query: { ...query },
    signal,
  });
}

/**
 * Creates a new seller store with owner membership and Starter subscription.
 */
export function createStore(
  accessToken: string,
  payload: CreateStoreInput,
  signal?: AbortSignal
): Promise<StoreSummary> {
  return apiClient.post<StoreSummary>("/stores", payload, {
    accessToken,
    signal,
  });
}

/**
 * Retrieves details for a store where the caller is an active member.
 */
export function getStoreById(
  accessToken: string,
  storeId: string,
  signal?: AbortSignal
): Promise<StoreSummary> {
  return apiClient.get<StoreSummary>(
    `/stores/${encodeURIComponent(storeId)}`,
    {
      accessToken,
      signal,
    }
  );
}

/**
 * Updates mutable metadata and settings for a store (`store:write` permission required).
 */
export function updateStoreById(
  accessToken: string,
  storeId: string,
  payload: UpdateStoreInput,
  signal?: AbortSignal
): Promise<StoreSummary> {
  return apiClient.patch<StoreSummary>(
    `/stores/${encodeURIComponent(storeId)}`,
    payload,
    {
      accessToken,
      signal,
    }
  );
}
