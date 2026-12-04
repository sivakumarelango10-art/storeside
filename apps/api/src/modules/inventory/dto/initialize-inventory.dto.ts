import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { trimString } from '../../catalog/catalog.utils';

/**
 * Request body for initializing inventory on an existing store product variant.
 */
export class InitializeInventoryDto {
  @ApiPropertyOptional({ type: Number, minimum: 0, default: 0, example: 25 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000000)
  onHand?: number;

  @ApiPropertyOptional({ type: Boolean, default: true, example: true })
  @IsOptional()
  @IsBoolean()
  trackInventory?: boolean;

  @ApiPropertyOptional({ type: Number, minimum: 0, default: 5, example: 5 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000000)
  lowStockThreshold?: number;

  @ApiPropertyOptional({ type: String, maxLength: 500, example: 'Opening warehouse count' })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(500)
  note?: string;
}
