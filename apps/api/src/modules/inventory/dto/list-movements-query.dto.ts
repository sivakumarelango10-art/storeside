import { ApiPropertyOptional } from '@nestjs/swagger';
import { InventoryMovementReason } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsISO8601, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { trimString } from '../../catalog/catalog.utils';

/**
 * Query parameters for listing immutable movement history for an inventory item.
 */
export class ListMovementsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: InventoryMovementReason })
  @IsOptional()
  @IsEnum(InventoryMovementReason)
  reason?: InventoryMovementReason;

  @ApiPropertyOptional({ type: String, maxLength: 64 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(64)
  referenceType?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  referenceId?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @IsISO8601()
  to?: string;
}
