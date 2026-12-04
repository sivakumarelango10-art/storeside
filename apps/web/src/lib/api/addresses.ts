import { apiClient } from "@/lib/api-client";
import type { SaveAddressInput, UserAddress } from "@/types/api";

export function listAddresses(
  accessToken: string,
  signal?: AbortSignal
): Promise<UserAddress[]> {
  return apiClient.get<UserAddress[]>("/account/addresses", {
    accessToken,
    signal,
  });
}

export function createAddress(
  accessToken: string,
  input: SaveAddressInput
): Promise<UserAddress> {
  return apiClient.post<UserAddress>("/account/addresses", input, {
    accessToken,
  });
}

export function updateAddress(
  accessToken: string,
  addressId: string,
  input: Partial<SaveAddressInput>
): Promise<UserAddress> {
  return apiClient.patch<UserAddress>(
    `/account/addresses/${addressId}`,
    input,
    {
      accessToken,
    }
  );
}

export function setDefaultAddress(
  accessToken: string,
  addressId: string
): Promise<UserAddress> {
  return apiClient.post<UserAddress>(
    `/account/addresses/${addressId}/default`,
    undefined,
    {
      accessToken,
    }
  );
}

export function deleteAddress(
  accessToken: string,
  addressId: string
): Promise<{ deleted: true; id: string }> {
  return apiClient.delete<{ deleted: true; id: string }>(
    `/account/addresses/${addressId}`,
    {
      accessToken,
    }
  );
}
