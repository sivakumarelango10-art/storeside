import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  MemberStatus,
  OrderStatus,
  PaymentStatus,
  PlatformRole,
  StoreRole,
  StoreStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export const PLAN_CODE_REGEX = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
export const CURRENCY_CODE_REGEX = /^[A-Z]{3}$/;

function transformBooleanQuery({ value }: { value: unknown }): unknown {
  if (value === true || value === 'true') {
    return true;
  }
  if (value === false || value === 'false') {
    return false;
  }
  return value;
}

export class AdminStoresQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search by store name, slug, or owner email' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: StoreStatus })
  @IsOptional()
  @IsEnum(StoreStatus)
  status?: StoreStatus;
}

export class AdminUsersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search by email or full name' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: PlatformRole })
  @IsOptional()
  @IsEnum(PlatformRole)
  platformRole?: PlatformRole;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(transformBooleanQuery)
  @IsBoolean()
  isActive?: boolean;
}

export class AdminSubscriptionsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SubscriptionStatus })
  @IsOptional()
  @IsEnum(SubscriptionStatus)
  status?: SubscriptionStatus;

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  planId?: string;

  @ApiPropertyOptional({ description: 'Search by store name, slug, or plan code' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class AdminAuditLogsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  actorId?: string;

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional({ example: 'admin.store.suspended' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  action?: string;

  @ApiPropertyOptional({ example: 'store' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  resourceType?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({ description: 'Search by action, resource type, actor email, or store' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class AdminModerationReasonDto {
  @ApiPropertyOptional({ maxLength: 500, example: 'Policy compliance review' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AdminUpdateUserRoleDto {
  @ApiProperty({ enum: PlatformRole })
  @IsEnum(PlatformRole)
  platformRole!: PlatformRole;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AdminEntitlementInputDto {
  @ApiProperty({ example: 'max_products' })
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  @Matches(PLAN_CODE_REGEX, {
    message: 'Entitlement key must use lowercase alphanumeric characters and underscores only',
  })
  key!: string;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0, example: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  limitValue?: number | null;

  @ApiProperty({ type: Boolean, example: true })
  @IsBoolean()
  featureEnabled!: boolean;
}

export class AdminCreatePlanDto {
  @ApiProperty({ example: 'pro_merchant' })
  @IsString()
  @MinLength(2)
  @MaxLength(48)
  @Matches(PLAN_CODE_REGEX, {
    message: 'Plan code must use lowercase alphanumeric characters and underscores only',
  })
  code!: string;

  @ApiProperty({ example: 'Pro Merchant' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiProperty({ type: Number, minimum: 0, example: 1999 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  priceMonthly!: number;

  @ApiPropertyOptional({ type: Number, minimum: 0, nullable: true, example: 19990 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  priceYearly?: number | null;

  @ApiPropertyOptional({ default: 'INR', example: 'INR' })
  @IsOptional()
  @IsString()
  @Matches(CURRENCY_CODE_REGEX, { message: 'Currency must be a 3-letter uppercase ISO code' })
  currency = 'INR';

  @ApiPropertyOptional({ type: Boolean, default: true })
  @IsOptional()
  @IsBoolean()
  isActive = true;

  @ApiPropertyOptional({ type: () => [AdminEntitlementInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(32)
  @ValidateNested({ each: true })
  @Type(() => AdminEntitlementInputDto)
  entitlements?: AdminEntitlementInputDto[];
}

export class AdminUpdatePlanDto {
  @ApiPropertyOptional({ example: 'Growth Plus' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ type: Number, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  priceMonthly?: number;

  @ApiPropertyOptional({ type: Number, minimum: 0, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  priceYearly?: number | null;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @IsString()
  @Matches(CURRENCY_CODE_REGEX, { message: 'Currency must be a 3-letter uppercase ISO code' })
  currency?: string;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ type: () => [AdminEntitlementInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(32)
  @ValidateNested({ each: true })
  @Type(() => AdminEntitlementInputDto)
  entitlements?: AdminEntitlementInputDto[];
}

export class AdminCreateSubscriptionDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  storeId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  planId!: string;

  @ApiPropertyOptional({ enum: SubscriptionStatus, default: SubscriptionStatus.active })
  @IsOptional()
  @IsEnum(SubscriptionStatus)
  status: SubscriptionStatus = SubscriptionStatus.active;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @IsDateString()
  currentPeriodStart?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  @IsOptional()
  @IsDateString()
  currentPeriodEnd?: string | null;

  @ApiPropertyOptional({ type: Boolean, default: false })
  @IsOptional()
  @IsBoolean()
  cancelAtPeriodEnd = false;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AdminUpdateSubscriptionDto {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  planId?: string;

  @ApiPropertyOptional({ enum: SubscriptionStatus })
  @IsOptional()
  @IsEnum(SubscriptionStatus)
  status?: SubscriptionStatus;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  @IsOptional()
  @IsDateString()
  currentPeriodStart?: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  @IsOptional()
  @IsDateString()
  currentPeriodEnd?: string | null;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  cancelAtPeriodEnd?: boolean;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export interface AdminEntitlementView {
  id: string;
  key: string;
  limitValue: number | null;
  featureEnabled: boolean;
}

export interface AdminPlanView {
  id: string;
  code: string;
  name: string;
  description: string | null;
  priceMonthly: number;
  priceYearly: number | null;
  currency: string;
  isActive: boolean;
  activeSubscriptionCount: number;
  totalSubscriptionCount: number;
  entitlements: AdminEntitlementView[];
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminSubscriptionView {
  id: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
  storeStatus: StoreStatus;
  planId: string;
  planCode: string;
  planName: string;
  planCurrency: string;
  planPriceMonthly: number;
  status: SubscriptionStatus;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  cancelledAt: Date | null;
  entitlements: AdminEntitlementView[];
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminStoreOwnerSummary {
  id: string;
  email: string;
  fullName: string | null;
  isActive: boolean;
}

export interface AdminStoreSubscriptionBrief {
  id: string;
  status: SubscriptionStatus;
  planId: string;
  planCode: string;
  planName: string;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

export interface AdminStoreSummaryView {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  status: StoreStatus;
  defaultCurrency: string;
  timezone: string;
  owner: AdminStoreOwnerSummary;
  memberCount: number;
  productCount: number;
  orderCount: number;
  currentSubscription: AdminStoreSubscriptionBrief | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminStoreMemberView {
  id: string;
  userId: string;
  email: string;
  fullName: string | null;
  role: StoreRole;
  status: MemberStatus;
  userIsActive: boolean;
  userPlatformRole: PlatformRole;
  joinedAt: Date | null;
  invitedAt: Date | null;
}

export interface AdminStoreOrderBrief {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  grandTotal: number;
  currency: string;
  placedAt: Date;
}

export interface AdminAuditLogView {
  id: string;
  storeId: string | null;
  storeName: string | null;
  storeSlug: string | null;
  actorId: string | null;
  actorEmail: string | null;
  actorFullName: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface AdminStoreDetailView extends AdminStoreSummaryView {
  members: AdminStoreMemberView[];
  subscriptions: Array<{
    id: string;
    status: SubscriptionStatus;
    planId: string;
    planCode: string;
    planName: string;
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
    cancelledAt: Date | null;
    entitlements: AdminEntitlementView[];
    createdAt: Date;
  }>;
  recentOrders: AdminStoreOrderBrief[];
  recentAuditLogs: AdminAuditLogView[];
}

export interface AdminUserSummaryView {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  platformRole: PlatformRole;
  isActive: boolean;
  storeCount: number;
  ownedStoreCount: number;
  orderCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminUserMembershipView {
  id: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
  storeStatus: StoreStatus;
  role: StoreRole;
  status: MemberStatus;
  joinedAt: Date | null;
  createdAt: Date;
}

export interface AdminUserDetailView extends AdminUserSummaryView {
  memberships: AdminUserMembershipView[];
  recentAuditLogs: AdminAuditLogView[];
}

export interface AdminDashboardMetrics {
  totalUsers: number;
  activeUsers: number;
  suspendedUsers: number;
  superAdmins: number;
  totalStores: number;
  activeStores: number;
  suspendedStores: number;
  archivedStores: number;
  totalProducts: number;
  publishedProducts: number;
  totalOrders: number;
  activeSubscriptions: number;
  totalPlans: number;
}

export interface AdminDashboardView {
  metrics: AdminDashboardMetrics;
  ordersByStatus: Record<OrderStatus, number>;
  subscriptionsByStatus: Record<SubscriptionStatus, number>;
  revenueSummary: {
    collectedRealRevenue: number;
    simulatedDemoPaidTotal: number;
    simulatedDemoRefundedTotal: number;
    simulatedDemoOrderCount: number;
    currencyBreakdown: Array<{
      currency: string;
      simulatedDemoTotal: number;
      orderCount: number;
    }>;
    disclaimer: string;
  };
  recentStores: AdminStoreSummaryView[];
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    storeId: string;
    storeName: string;
    storeSlug: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    grandTotal: number;
    currency: string;
    isSimulatedDemo: boolean;
    placedAt: Date;
  }>;
  recentAuditLogs: AdminAuditLogView[];
}
