import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  DECIMAL_MONEY_PATTERN,
  normalizeMoneyInput,
  trimString,
} from '../../catalog/catalog.utils';

/**
 * Payload for creating a product variant (`POST /api/v1/stores/:storeId/products/:productId/variants`).
 */
export class CreateVariantDto {
  @ApiProperty({ example: 'Ceramic Mug - Matte Black', maxLength: 120 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title!: string;

  @ApiProperty({ example: 'MUG-BLK-001', maxLength: 64 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  sku!: string;

  @ApiPropertyOptional({ example: '8901234567891', maxLength: 64 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(64)
  barcode?: string;

  @ApiProperty({ type: String, example: '549.00' })
  @Transform(({ value }) => normalizeMoneyInput(value))
  @IsString()
  @IsNotEmpty()
  @Matches(DECIMAL_MONEY_PATTERN, {
    message: 'price must be a non-negative decimal with at most 2 decimal places',
  })
  price!: string;

  @ApiPropertyOptional({ type: String, example: '699.00' })
  @IsOptional()
  @Transform(({ value }) => normalizeMoneyInput(value))
  @IsString()
  @Matches(DECIMAL_MONEY_PATTERN, {
    message: 'compareAtPrice must be a non-negative decimal with at most 2 decimal places',
  })
  compareAtPrice?: string;

  @ApiPropertyOptional({ type: Object, example: { color: 'Matte Black', size: '350ml' } })
  @IsOptional()
  @IsObject()
  options?: Record<string, unknown>;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
