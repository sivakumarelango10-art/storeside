import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { CATALOG_SLUG_PATTERN, normalizeSlug, trimString } from '../../catalog/catalog.utils';

/**
 * Request payload for creating a category or subcategory (`POST /api/v1/stores/:storeId/categories`).
 */
export class CreateCategoryDto {
  @ApiProperty({ example: 'Handcrafted Mugs', minLength: 2, maxLength: 100 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 'handcrafted-mugs', minLength: 2, maxLength: 80 })
  @Transform(({ value }) => normalizeSlug(value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(80)
  @Matches(CATALOG_SLUG_PATTERN, {
    message: 'slug must contain lowercase alphanumeric words separated by single hyphens',
  })
  slug!: string;

  @ApiPropertyOptional({ example: 'Wheel-thrown stoneware mugs and cups.', maxLength: 500 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({
    description: 'Optional parent category UUID within the same store',
    nullable: true,
    example: '50000000-0000-4000-8000-000000000001',
  })
  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 100000, default: 0, example: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  sortOrder?: number;

  @ApiPropertyOptional({ default: true, example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
