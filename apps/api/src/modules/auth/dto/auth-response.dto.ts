import { ApiProperty } from '@nestjs/swagger';
import { PlatformRole, StoreRole, StoreStatus } from '@prisma/client';

export class StoreMembershipSummaryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  storeId!: string;

  @ApiProperty({ type: String, example: 'Demo Craft Store' })
  storeName!: string;

  @ApiProperty({ type: String, example: 'demo-craft' })
  storeSlug!: string;

  @ApiProperty({ enum: StoreStatus })
  storeStatus!: StoreStatus;

  @ApiProperty({ enum: StoreRole })
  role!: StoreRole;

  @ApiProperty({ type: [String], example: ['*'] })
  permissions!: string[];
}

export class AuthProfileDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, example: 'gopi@storeside.dev' })
  email!: string;

  @ApiProperty({ type: String, nullable: true })
  fullName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  avatarUrl!: string | null;

  @ApiProperty({ enum: PlatformRole })
  platformRole!: PlatformRole;

  @ApiProperty({ type: Boolean })
  isActive!: boolean;

  @ApiProperty({ type: () => [StoreMembershipSummaryDto] })
  memberships!: StoreMembershipSummaryDto[];
}
