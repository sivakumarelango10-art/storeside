import { ApiPropertyOptional } from '@nestjs/swagger';
import { ProductStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  CATALOG_SLUG_PATTERN,
  CURRENCY_CODE_PATTERN,
  DECIMAL_MONEY_PATTERN,
  normalizeCurrency,
  normalizeMoneyInput,
  normalizeSlug,
  trimString,
} from '../../catalog/catalog.utils';

/**
 * Payload for updating product metadata, pricing, status, or category links.
 */
export class UpdateProductDto {
  @ApiPropertyOptional({ minLength: 2, maxLength: 180 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(180)
  title?: string;

  @ApiPropertyOptional({ minLength: 2, maxLength: 120 })
  @IsOptional()
  @Transform(({ value }) => normalizeSlug(value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(120)
  @Matches(CATALOG_SLUG_PATTERN, {
    message: 'slug must contain lowercase alphanumeric words separated by single hyphens',
  })
  slug?: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 5000 })
  @IsOptional()
  @ValidateIf((_, val) => val !== null)
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @ApiPropertyOptional({ enum: ProductStatus })
  @IsOptional()
  @IsEnum(ProductStatus)
  status?: ProductStatus;

  @ApiPropertyOptional({ type: String, example: '549.00' })
  @IsOptional()
  @Transform(({ value }) => normalizeMoneyInput(value))
  @IsString()
  @Matches(DECIMAL_MONEY_PATTERN, {
    message: 'basePrice must be a non-negative decimal with at most 2 decimal places',
  })
  basePrice?: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '699.00' })
  @IsOptional()
  @ValidateIf((_, val) => val !== null)
  @Transform(({ value }) => normalizeMoneyInput(value))
  @IsString()
  @Matches(DECIMAL_MONEY_PATTERN, {
    message: 'compareAtPrice must be a non-negative decimal with at most 2 decimal places',
  })
  compareAtPrice?: string | null;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @Transform(({ value }) => normalizeCurrency(value))
  @IsString()
  @Matches(CURRENCY_CODE_PATTERN, {
    message: 'currency must be a 3-letter uppercase ISO-4217 currency code',
  })
  currency?: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 40 })
  @IsOptional()
  @ValidateIf((_, val) => val !== null)
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(40)
  skuPrefix?: string | null;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @ApiPropertyOptional({
    type: [String],
    description: 'Replaces category assignments when provided',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  categoryIds?: string[];
}
