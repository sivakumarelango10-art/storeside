import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MemberStatus, StoreRole, StoreStatus } from '@prisma/client';

export class StaffUserSummaryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String })
  email!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  fullName!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  avatarUrl!: string | null;
}

export class StaffMemberDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  storeId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  userId!: string;

  @ApiProperty({ enum: StoreRole })
  role!: StoreRole;

  @ApiProperty({ type: [String] })
  permissions!: string[];

  @ApiProperty({ type: [String] })
  effectivePermissions!: string[];

  @ApiProperty({ enum: MemberStatus })
  status!: MemberStatus;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  invitedById!: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  invitedAt!: Date | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  joinedAt!: Date | null;

  @ApiProperty({ type: () => StaffUserSummaryDto })
  user!: StaffUserSummaryDto;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}

export class PendingInvitationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  memberId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  storeId!: string;

  @ApiProperty({ type: String })
  storeName!: string;

  @ApiProperty({ type: String })
  storeSlug!: string;

  @ApiProperty({ enum: StoreStatus })
  storeStatus!: StoreStatus;

  @ApiProperty({ enum: StoreRole })
  role!: StoreRole;

  @ApiProperty({ type: [String] })
  effectivePermissions!: string[];

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  invitedAt!: Date | null;
}
