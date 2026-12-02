import { PlatformRole, StoreRole, StoreStatus } from '@prisma/client';
import { RequestWithId } from '../interceptors/request-id.interceptor';

export interface VerifiedTokenClaims {
  userId: string;
  email: string;
  userMetadata?: Record<string, unknown>;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  platformRole: PlatformRole;
  isActive: boolean;
}

export interface StoreMembershipContext {
  storeId: string;
  storeName: string;
  storeSlug: string;
  storeStatus: StoreStatus;
  role: StoreRole;
  permissions: string[];
}

export interface AuthenticatedRequest extends RequestWithId {
  accessToken?: string;
  verifiedClaims?: VerifiedTokenClaims;
  user?: AuthenticatedUser;
  storeMembership?: StoreMembershipContext;
}
