import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { StoreRole, StoreStatus, SubscriptionStatus } from '@prisma/client';

export class StoreEntitlementDto {
  @ApiProperty({ type: String, example: 'max_products' })
  key!: string;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 25 })
  limitValue!: number | null;

  @ApiProperty({ type: Boolean, example: true })
  featureEnabled!: boolean;
}

export class StoreSubscriptionSummaryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: SubscriptionStatus })
  status!: SubscriptionStatus;

  @ApiProperty({ type: String, example: 'starter' })
  planCode!: string;

  @ApiProperty({ type: String, example: 'Starter' })
  planName!: string;

  @ApiProperty({ type: () => [StoreEntitlementDto] })
  entitlements!: StoreEntitlementDto[];
}

export class StoreSummaryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  ownerId!: string;

  @ApiProperty({ type: String, example: 'Urban Craft Studio' })
  name!: string;

  @ApiProperty({ type: String, example: 'urban-craft' })
  slug!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  logoUrl!: string | null;

  @ApiProperty({ enum: StoreStatus })
  status!: StoreStatus;

  @ApiProperty({ type: String, example: 'INR' })
  defaultCurrency!: string;

  @ApiProperty({ type: String, example: 'Asia/Kolkata' })
  timezone!: string;

  @ApiProperty({ type: Object })
  settings!: Record<string, unknown>;

  @ApiProperty({ enum: StoreRole })
  myRole!: StoreRole;

  @ApiProperty({ type: [String] })
  myPermissions!: string[];

  @ApiPropertyOptional({ type: () => StoreSubscriptionSummaryDto, nullable: true })
  subscription?: StoreSubscriptionSummaryDto | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}
