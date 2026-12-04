import { ApiPropertyOptional } from '@nestjs/swagger';
import { MemberStatus, StoreRole } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

/**
 * Query parameters for listing store staff (`GET /api/v1/stores/:storeId/staff`).
 */
export class ListStaffQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: MemberStatus })
  @IsOptional()
  @IsEnum(MemberStatus)
  status?: MemberStatus;

  @ApiPropertyOptional({ enum: StoreRole })
  @IsOptional()
  @IsEnum(StoreRole)
  role?: StoreRole;

  @ApiPropertyOptional({ example: 'staff@storeside.dev', maxLength: 80 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(80)
  search?: string;
}
