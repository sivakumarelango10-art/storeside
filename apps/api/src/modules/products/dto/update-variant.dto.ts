import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  DECIMAL_MONEY_PATTERN,
  normalizeMoneyInput,
  trimString,
} from '../../catalog/catalog.utils';

/**
 * Payload for updating a product variant (`PATCH /api/v1/stores/:storeId/products/:productId/variants/:variantId`).
 */
export class UpdateVariantDto {
  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional({ maxLength: 64 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  sku?: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 64 })
  @IsOptional()
  @ValidateIf((_, val) => val !== null)
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(64)
  barcode?: string | null;

  @ApiPropertyOptional({ type: String, example: '599.00' })
  @IsOptional()
  @Transform(({ value }) => normalizeMoneyInput(value))
  @IsString()
  @Matches(DECIMAL_MONEY_PATTERN, {
    message: 'price must be a non-negative decimal with at most 2 decimal places',
  })
  price?: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '699.00' })
  @IsOptional()
  @ValidateIf((_, val) => val !== null)
  @Transform(({ value }) => normalizeMoneyInput(value))
  @IsString()
  @Matches(DECIMAL_MONEY_PATTERN, {
    message: 'compareAtPrice must be a non-negative decimal with at most 2 decimal places',
  })
  compareAtPrice?: string | null;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  options?: Record<string, unknown>;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
