import { apiClient } from "@/lib/api-client";
import type {
  AdminAuditLogItem,
  AdminDashboardView,
  AdminPlan,
  AdminStoreDetail,
  AdminStoreSummary,
  AdminSubscription,
  AdminUserDetail,
  AdminUserSummary,
  CreateAdminPlanInput,
  CreateAdminSubscriptionInput,
  PaginationMeta,
  PlatformRole,
  StoreStatus,
  SubscriptionStatus,
  UpdateAdminPlanInput,
  UpdateAdminSubscriptionInput,
} from "@/types/api";

export function getAdminDashboard(
  accessToken: string,
  signal?: AbortSignal
): Promise<AdminDashboardView> {
  return apiClient.get<AdminDashboardView>("/admin/dashboard", {
    accessToken,
    signal,
  });
}

export function listAdminStores(
  accessToken: string,
  query: {
    page?: number;
    limit?: number;
    search?: string;
    status?: StoreStatus;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
  } = {},
  signal?: AbortSignal
): Promise<{ items: AdminStoreSummary[]; meta: PaginationMeta }> {
  return apiClient.getPaginated<AdminStoreSummary>("/admin/stores", {
    accessToken,
    query: { ...query },
    signal,
  });
}

export function getAdminStoreDetail(
  accessToken: string,
  storeId: string,
  signal?: AbortSignal
): Promise<AdminStoreDetail> {
  return apiClient.get<AdminStoreDetail>(`/admin/stores/${storeId}`, {
    accessToken,
    signal,
  });
}

export function suspendAdminStore(
  accessToken: string,
  storeId: string,
  reason?: string
): Promise<AdminStoreDetail> {
  return apiClient.post<AdminStoreDetail>(`/admin/stores/${storeId}/suspend`, {
    accessToken,
    body: reason?.trim() ? { reason: reason.trim() } : {},
  });
}

export function reactivateAdminStore(
  accessToken: string,
  storeId: string,
  reason?: string
): Promise<AdminStoreDetail> {
  return apiClient.post<AdminStoreDetail>(
    `/admin/stores/${storeId}/reactivate`,
    {
      accessToken,
      body: reason?.trim() ? { reason: reason.trim() } : {},
    }
  );
}

export function listAdminUsers(
  accessToken: string,
  query: {
    page?: number;
    limit?: number;
    search?: string;
    platformRole?: PlatformRole;
    isActive?: boolean;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
  } = {},
  signal?: AbortSignal
): Promise<{ items: AdminUserSummary[]; meta: PaginationMeta }> {
  return apiClient.getPaginated<AdminUserSummary>("/admin/users", {
    accessToken,
    query: {
      ...query,
      isActive:
        query.isActive === undefined ? undefined : String(query.isActive),
    },
    signal,
  });
}

export function getAdminUserDetail(
  accessToken: string,
  userId: string,
  signal?: AbortSignal
): Promise<AdminUserDetail> {
  return apiClient.get<AdminUserDetail>(`/admin/users/${userId}`, {
    accessToken,
    signal,
  });
}

export function suspendAdminUser(
  accessToken: string,
  userId: string,
  reason?: string
): Promise<AdminUserDetail> {
  return apiClient.post<AdminUserDetail>(`/admin/users/${userId}/suspend`, {
    accessToken,
    body: reason?.trim() ? { reason: reason.trim() } : {},
  });
}

export function reactivateAdminUser(
  accessToken: string,
  userId: string,
  reason?: string
): Promise<AdminUserDetail> {
  return apiClient.post<AdminUserDetail>(`/admin/users/${userId}/reactivate`, {
    accessToken,
    body: reason?.trim() ? { reason: reason.trim() } : {},
  });
}

export function updateAdminUserRole(
  accessToken: string,
  userId: string,
  platformRole: PlatformRole,
  reason?: string
): Promise<AdminUserDetail> {
  return apiClient.patch<AdminUserDetail>(`/admin/users/${userId}/role`, {
    accessToken,
    body: {
      platformRole,
      ...(reason?.trim() ? { reason: reason.trim() } : {}),
    },
  });
}

export function listAdminPlans(
  accessToken: string,
  signal?: AbortSignal
): Promise<AdminPlan[]> {
  return apiClient.get<AdminPlan[]>("/admin/plans", {
    accessToken,
    signal,
  });
}

export function createAdminPlan(
  accessToken: string,
  input: CreateAdminPlanInput
): Promise<AdminPlan> {
  return apiClient.post<AdminPlan>("/admin/plans", {
    accessToken,
    body: input,
  });
}

export function updateAdminPlan(
  accessToken: string,
  planId: string,
  input: UpdateAdminPlanInput
): Promise<AdminPlan> {
  return apiClient.patch<AdminPlan>(`/admin/plans/${planId}`, {
    accessToken,
    body: input,
  });
}

export function listAdminSubscriptions(
  accessToken: string,
  query: {
    page?: number;
    limit?: number;
    status?: SubscriptionStatus;
    planId?: string;
    search?: string;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
  } = {},
  signal?: AbortSignal
): Promise<{ items: AdminSubscription[]; meta: PaginationMeta }> {
  return apiClient.getPaginated<AdminSubscription>("/admin/subscriptions", {
    accessToken,
    query: { ...query },
    signal,
  });
}

export function createAdminSubscription(
  accessToken: string,
  input: CreateAdminSubscriptionInput
): Promise<AdminSubscription> {
  return apiClient.post<AdminSubscription>("/admin/subscriptions", {
    accessToken,
    body: input,
  });
}

export function updateAdminSubscription(
  accessToken: string,
  subscriptionId: string,
  input: UpdateAdminSubscriptionInput
): Promise<AdminSubscription> {
  return apiClient.patch<AdminSubscription>(
    `/admin/subscriptions/${subscriptionId}`,
    {
      accessToken,
      body: input,
    }
  );
}

export function listAdminAuditLogs(
  accessToken: string,
  query: {
    page?: number;
    limit?: number;
    actorId?: string;
    storeId?: string;
    action?: string;
    resourceType?: string;
    from?: string;
    to?: string;
    search?: string;
    sortOrder?: "asc" | "desc";
  } = {},
  signal?: AbortSignal
): Promise<{ items: AdminAuditLogItem[]; meta: PaginationMeta }> {
  return apiClient.getPaginated<AdminAuditLogItem>("/admin/audit-logs", {
    accessToken,
    query: { ...query },
    signal,
  });
}
