import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProductStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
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
  ValidateNested,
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

export class InitialProductVariantDto {
  @ApiPropertyOptional({ example: 'Standard / Blue', maxLength: 120 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title?: string;

  @ApiProperty({ example: 'MUG-BLU-001', maxLength: 64 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  sku!: string;

  @ApiPropertyOptional({ example: '8901234567890', maxLength: 64 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(64)
  barcode?: string;

  @ApiPropertyOptional({
    type: String,
    example: '499.00',
    description: 'Defaults to product basePrice if omitted',
  })
  @IsOptional()
  @Transform(({ value }) => normalizeMoneyInput(value))
  @IsString()
  @Matches(DECIMAL_MONEY_PATTERN, {
    message: 'price must be a non-negative decimal with at most 2 decimal places',
  })
  price?: string;

  @ApiPropertyOptional({ type: String, example: '599.00' })
  @IsOptional()
  @Transform(({ value }) => normalizeMoneyInput(value))
  @IsString()
  @Matches(DECIMAL_MONEY_PATTERN, {
    message: 'compareAtPrice must be a non-negative decimal with at most 2 decimal places',
  })
  compareAtPrice?: string;

  @ApiPropertyOptional({ type: Object, example: { color: 'Cobalt Blue' } })
  @IsOptional()
  @IsObject()
  options?: Record<string, unknown>;
}

/**
 * Payload for creating a store product (`POST /api/v1/stores/:storeId/products`).
 */
export class CreateProductDto {
  @ApiProperty({ example: 'Stoneware Pour-Over Mug', minLength: 2, maxLength: 180 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(180)
  title!: string;

  @ApiProperty({ example: 'stoneware-pour-over-mug', minLength: 2, maxLength: 120 })
  @Transform(({ value }) => normalizeSlug(value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(120)
  @Matches(CATALOG_SLUG_PATTERN, {
    message: 'slug must contain lowercase alphanumeric words separated by single hyphens',
  })
  slug!: string;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ enum: ProductStatus, default: ProductStatus.draft })
  @IsOptional()
  @IsEnum(ProductStatus)
  status?: ProductStatus;

  @ApiProperty({ type: String, example: '499.00' })
  @Transform(({ value }) => normalizeMoneyInput(value))
  @IsString()
  @IsNotEmpty()
  @Matches(DECIMAL_MONEY_PATTERN, {
    message: 'basePrice must be a non-negative decimal with at most 2 decimal places',
  })
  basePrice!: string;

  @ApiPropertyOptional({ type: String, example: '599.00' })
  @IsOptional()
  @Transform(({ value }) => normalizeMoneyInput(value))
  @IsString()
  @Matches(DECIMAL_MONEY_PATTERN, {
    message: 'compareAtPrice must be a non-negative decimal with at most 2 decimal places',
  })
  compareAtPrice?: string;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @Transform(({ value }) => normalizeCurrency(value))
  @IsString()
  @Matches(CURRENCY_CODE_PATTERN, {
    message: 'currency must be a 3-letter uppercase ISO-4217 currency code',
  })
  currency?: string;

  @ApiPropertyOptional({ example: 'MUG', maxLength: 40 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(40)
  skuPrefix?: string;

  @ApiPropertyOptional({ type: Object, example: { material: 'Stoneware' } })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  categoryIds?: string[];

  @ApiPropertyOptional({ type: () => InitialProductVariantDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => InitialProductVariantDto)
  defaultVariant?: InitialProductVariantDto;
}
