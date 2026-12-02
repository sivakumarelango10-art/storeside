import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { StoreRole } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsArray, IsEmail, IsEnum, IsOptional, IsString } from 'class-validator';

/**
 * Payload for inviting an existing synced user to a store (`POST /api/v1/stores/:storeId/staff`).
 */
export class InviteStaffDto {
  @ApiProperty({ example: 'staff@storeside.dev' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  email!: string;

  @ApiPropertyOptional({ enum: StoreRole, default: StoreRole.staff })
  @IsOptional()
  @IsEnum(StoreRole)
  role: StoreRole = StoreRole.staff;

  @ApiPropertyOptional({
    type: [String],
    example: ['catalog:read', 'orders:read'],
    description: 'Optional explicit permissions in addition to role defaults',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissions?: string[];
}
