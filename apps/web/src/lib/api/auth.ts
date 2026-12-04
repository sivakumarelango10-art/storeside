import { apiClient } from "@/lib/api-client";
import type {
  AuthProfile,
  SyncUserInput,
  UpdateProfileInput,
} from "@/types/api";

/**
 * Idempotently provisions or refreshes the authenticated user's profile in NestJS.
 */
export function syncUserProfile(
  accessToken: string,
  payload: SyncUserInput = {},
  signal?: AbortSignal
): Promise<AuthProfile> {
  return apiClient.post<AuthProfile>("/auth/sync", payload, {
    accessToken,
    signal,
  });
}

/**
 * Fetches the verified user's profile and active store memberships from NestJS.
 */
export function getMyProfile(
  accessToken: string,
  signal?: AbortSignal
): Promise<AuthProfile> {
  return apiClient.get<AuthProfile>("/auth/me", {
    accessToken,
    signal,
  });
}

/**
 * Updates self-service profile fields (`fullName`, `avatarUrl`) via NestJS.
 */
export function updateMyProfile(
  accessToken: string,
  payload: UpdateProfileInput,
  signal?: AbortSignal
): Promise<AuthProfile> {
  return apiClient.patch<AuthProfile>("/auth/me", payload, {
    accessToken,
    signal,
  });
}
