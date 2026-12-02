import { ApiPropertyOptional } from '@nestjs/swagger';
import { StoreRole, StoreStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

/**
 * Query parameters for listing the authenticated user's stores (`GET /api/v1/stores`).
 */
export class ListStoresQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: [StoreStatus.active, StoreStatus.suspended] })
  @IsOptional()
  @IsIn([StoreStatus.active, StoreStatus.suspended])
  status?: typeof StoreStatus.active | typeof StoreStatus.suspended;

  @ApiPropertyOptional({ enum: StoreRole })
  @IsOptional()
  @IsEnum(StoreRole)
  role?: StoreRole;

  @ApiPropertyOptional({ example: 'urban', maxLength: 80 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(80)
  search?: string;
}
