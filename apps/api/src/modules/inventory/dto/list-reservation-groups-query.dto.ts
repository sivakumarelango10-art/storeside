import { ApiPropertyOptional } from '@nestjs/swagger';
import { StockReservationStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { trimString } from '../../catalog/catalog.utils';

/**
 * Query parameters for listing reservation groups in a store.
 */
export class ListReservationGroupsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: StockReservationStatus })
  @IsOptional()
  @IsEnum(StockReservationStatus)
  status?: StockReservationStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  checkoutSessionId?: string;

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
}
