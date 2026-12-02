import { ApiPropertyOptional } from '@nestjs/swagger';
import { MemberStatus, StoreRole } from '@prisma/client';
import { IsArray, IsEnum, IsIn, IsOptional, IsString } from 'class-validator';

/**
 * Payload for updating a store staff member's role, permissions, or status.
 */
export class UpdateStaffMemberDto {
  @ApiPropertyOptional({ enum: StoreRole })
  @IsOptional()
  @IsEnum(StoreRole)
  role?: StoreRole;

  @ApiPropertyOptional({
    type: [String],
    example: ['catalog:read', 'catalog:write', 'orders:read'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissions?: string[];

  @ApiPropertyOptional({ enum: [MemberStatus.active, MemberStatus.suspended] })
  @IsOptional()
  @IsIn([MemberStatus.active, MemberStatus.suspended])
  status?: typeof MemberStatus.active | typeof MemberStatus.suspended;
}
