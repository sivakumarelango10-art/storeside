import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const STOREFRONT_PRODUCT_SORTS = ['popular', 'newest', 'price-asc', 'price-desc'] as const;
export type StorefrontProductSort = (typeof STOREFRONT_PRODUCT_SORTS)[number];

function transformBooleanFlag(value: unknown): unknown {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return value;
}

/**
 * Public storefront product search, filtering, and pagination query parameters.
 */
export class ListStorefrontProductsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'ceramic', maxLength: 100 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ example: 'ceramics-tableware', maxLength: 80 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @MaxLength(80)
  @Matches(SLUG_PATTERN, {
    message: 'categorySlug must contain lowercase alphanumeric words separated by single hyphens',
  })
  categorySlug?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional({ example: 'hearth-and-kiln', maxLength: 63 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase().replace(/^@+/, '') : value,
  )
  @IsString()
  @MaxLength(63)
  @Matches(SLUG_PATTERN, {
    message: 'storeSlug must contain lowercase alphanumeric words separated by single hyphens',
  })
  storeSlug?: string;

  @ApiPropertyOptional({ minimum: 0, example: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional({ minimum: 0, example: 5000 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => transformBooleanFlag(value))
  @IsBoolean()
  inStock?: boolean;

  @ApiPropertyOptional({ enum: STOREFRONT_PRODUCT_SORTS, default: 'newest' })
  @IsOptional()
  @IsIn(STOREFRONT_PRODUCT_SORTS)
  sort?: StorefrontProductSort;
}

/**
 * Optional query parameters for looking up a single public product by slug.
 */
export class GetStorefrontProductQueryDto {
  @ApiPropertyOptional({ example: 'demo-craft', maxLength: 63 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase().replace(/^@+/, '') : value,
  )
  @IsString()
  @MaxLength(63)
  @Matches(SLUG_PATTERN, {
    message: 'storeSlug must contain lowercase alphanumeric words separated by single hyphens',
  })
  storeSlug?: string;
}

/**
 * Query parameters for public category listing (`GET /api/v1/storefront/categories`).
 */
export class ListStorefrontCategoriesQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional({ example: 'demo-craft', maxLength: 63 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase().replace(/^@+/, '') : value,
  )
  @IsString()
  @MaxLength(63)
  @Matches(SLUG_PATTERN, {
    message: 'storeSlug must contain lowercase alphanumeric words separated by single hyphens',
  })
  storeSlug?: string;
}

/**
 * Query parameters for public storefront store discovery (`GET /api/v1/storefront/stores`).
 */
export class ListStorefrontStoresQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'craft', maxLength: 80 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ example: 'apparel', maxLength: 80 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @MaxLength(80)
  @Matches(SLUG_PATTERN, {
    message: 'categorySlug must contain lowercase alphanumeric words separated by single hyphens',
  })
  categorySlug?: string;
}
