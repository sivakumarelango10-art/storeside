import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import {
  CATALOG_SLUG_PATTERN,
  DECIMAL_MONEY_PATTERN,
  normalizeMoneyInput,
  normalizeSlug,
  parseOptionalBooleanQuery,
  trimString,
} from '../../catalog/catalog.utils';

export enum StorefrontProductSort {
  NEWEST = 'newest',
  OLDEST = 'oldest',
  PRICE_ASC = 'priceAsc',
  PRICE_DESC = 'priceDesc',
  TITLE_ASC = 'titleAsc',
  TITLE_DESC = 'titleDesc',
}

export class ListStorefrontProductsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'mug', maxLength: 80 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(80)
  search?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ example: 'ceramics', maxLength: 80 })
  @IsOptional()
  @Transform(({ value }) => normalizeSlug(value))
  @IsString()
  @MaxLength(80)
  @Matches(CATALOG_SLUG_PATTERN, {
    message: 'categorySlug must contain lowercase alphanumeric words separated by single hyphens',
  })
  categorySlug?: string;

  @ApiPropertyOptional({ type: String, example: '100.00' })
  @IsOptional()
  @Transform(({ value }) => normalizeMoneyInput(value))
  @IsString()
  @Matches(DECIMAL_MONEY_PATTERN, {
    message: 'minPrice must be a non-negative decimal with at most 2 decimal places',
  })
  minPrice?: string;

  @ApiPropertyOptional({ type: String, example: '2000.00' })
  @IsOptional()
  @Transform(({ value }) => normalizeMoneyInput(value))
  @IsString()
  @Matches(DECIMAL_MONEY_PATTERN, {
    message: 'maxPrice must be a non-negative decimal with at most 2 decimal places',
  })
  maxPrice?: string;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBooleanQuery(value))
  @IsBoolean()
  inStock?: boolean;

  @ApiPropertyOptional({ enum: StorefrontProductSort, default: StorefrontProductSort.NEWEST })
  @IsOptional()
  @IsEnum(StorefrontProductSort)
  sort?: StorefrontProductSort;
}

export class StorefrontCategoryDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  parentId!: string | null;

  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({ type: String })
  slug!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: Number })
  sortOrder!: number;

  @ApiPropertyOptional({ type: () => [StorefrontCategoryDto] })
  children?: StorefrontCategoryDto[];
}

export class StorefrontOverviewDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({ type: String })
  slug!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  logoUrl!: string | null;

  @ApiProperty({ type: String, example: 'INR' })
  defaultCurrency!: string;

  @ApiProperty({ type: () => [StorefrontCategoryDto] })
  categories!: StorefrontCategoryDto[];
}

export class StorefrontMediaDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String })
  publicUrl!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  altText!: string | null;

  @ApiProperty({ type: Number })
  sortOrder!: number;

  @ApiProperty({ type: Boolean })
  isPrimary!: boolean;
}

export class StorefrontVariantDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String })
  sku!: string;

  @ApiProperty({ type: String, example: '499.00' })
  price!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '599.00' })
  compareAtPrice!: string | null;

  @ApiProperty({ type: Object })
  options!: Record<string, unknown>;

  @ApiProperty({ type: Boolean })
  isDefault!: boolean;

  @ApiProperty({ type: Boolean })
  inStock!: boolean;
}

export class StorefrontProductSummaryDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String })
  slug!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: String, example: '499.00' })
  basePrice!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '599.00' })
  compareAtPrice!: string | null;

  @ApiProperty({ type: String, example: 'INR' })
  currency!: string;

  @ApiPropertyOptional({ type: () => StorefrontMediaDto, nullable: true })
  primaryMedia!: StorefrontMediaDto | null;

  @ApiProperty({ type: () => [StorefrontCategoryDto] })
  categories!: StorefrontCategoryDto[];

  @ApiPropertyOptional({ type: () => StorefrontVariantDto, nullable: true })
  defaultVariant!: StorefrontVariantDto | null;

  @ApiProperty({ type: Number })
  activeVariantCount!: number;

  @ApiProperty({ type: Date })
  createdAt!: Date;
}

export class StorefrontProductDetailDto extends StorefrontProductSummaryDto {
  @ApiProperty({ type: Object })
  metadata!: Record<string, unknown>;

  @ApiProperty({ type: () => [StorefrontVariantDto] })
  variants!: StorefrontVariantDto[];

  @ApiProperty({ type: () => [StorefrontMediaDto] })
  media!: StorefrontMediaDto[];
}
