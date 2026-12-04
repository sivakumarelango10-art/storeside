import { apiClient } from "@/lib/api-client";
import type {
  DeclineInvitationResult,
  InviteStaffInput,
  ListStaffQuery,
  PaginationMeta,
  PendingInvitation,
  RemoveStaffResult,
  StaffMember,
  UpdateStaffMemberInput,
} from "@/types/api";

/**
 * Lists staff members and pending invitations for a store (`staff:read` required).
 */
export function listStoreStaff(
  accessToken: string,
  storeId: string,
  query: ListStaffQuery = {},
  signal?: AbortSignal
): Promise<{ items: StaffMember[]; meta: PaginationMeta }> {
  return apiClient.getPaginated<StaffMember>(
    `/stores/${encodeURIComponent(storeId)}/staff`,
    {
      accessToken,
      query: { ...query },
      signal,
    }
  );
}

/**
 * Invites an existing synced user to join a store (`staff:write` required).
 */
export function inviteStoreStaff(
  accessToken: string,
  storeId: string,
  payload: InviteStaffInput,
  signal?: AbortSignal
): Promise<StaffMember> {
  return apiClient.post<StaffMember>(
    `/stores/${encodeURIComponent(storeId)}/staff`,
    payload,
    {
      accessToken,
      signal,
    }
  );
}

/**
 * Updates a store staff member's role, explicit permissions, or status (`staff:write` required).
 */
export function updateStoreStaffMember(
  accessToken: string,
  storeId: string,
  memberId: string,
  payload: UpdateStaffMemberInput,
  signal?: AbortSignal
): Promise<StaffMember> {
  return apiClient.patch<StaffMember>(
    `/stores/${encodeURIComponent(storeId)}/staff/${encodeURIComponent(memberId)}`,
    payload,
    {
      accessToken,
      signal,
    }
  );
}

/**
 * Removes a staff member or revokes a pending store invitation (`staff:write` required).
 */
export function removeStoreStaffMember(
  accessToken: string,
  storeId: string,
  memberId: string,
  signal?: AbortSignal
): Promise<RemoveStaffResult> {
  return apiClient.delete<RemoveStaffResult>(
    `/stores/${encodeURIComponent(storeId)}/staff/${encodeURIComponent(memberId)}`,
    {
      accessToken,
      signal,
    }
  );
}

/**
 * Lists pending store staff invitations for the currently authenticated user.
 */
export function listMyInvitations(
  accessToken: string,
  signal?: AbortSignal
): Promise<PendingInvitation[]> {
  return apiClient.get<PendingInvitation[]>("/auth/invitations", {
    accessToken,
    signal,
  });
}

/**
 * Accepts a pending store staff invitation addressed to the authenticated user.
 */
export function acceptMyInvitation(
  accessToken: string,
  memberId: string,
  signal?: AbortSignal
): Promise<StaffMember> {
  return apiClient.post<StaffMember>(
    `/auth/invitations/${encodeURIComponent(memberId)}/accept`,
    undefined,
    {
      accessToken,
      signal,
    }
  );
}

/**
 * Declines a pending store staff invitation addressed to the authenticated user.
 */
export function declineMyInvitation(
  accessToken: string,
  memberId: string,
  signal?: AbortSignal
): Promise<DeclineInvitationResult> {
  return apiClient.post<DeclineInvitationResult>(
    `/auth/invitations/${encodeURIComponent(memberId)}/decline`,
    undefined,
    {
      accessToken,
      signal,
    }
  );
}
