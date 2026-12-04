import { ApiPropertyOptional } from '@nestjs/swagger';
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
  ValidateIf,
} from 'class-validator';
import { CATALOG_SLUG_PATTERN, normalizeSlug, trimString } from '../../catalog/catalog.utils';

/**
 * Request payload for updating a category (`PATCH /api/v1/stores/:storeId/categories/:categoryId`).
 */
export class UpdateCategoryDto {
  @ApiPropertyOptional({ example: 'Ceramic Drinkware', minLength: 2, maxLength: 100 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ example: 'ceramic-drinkware', minLength: 2, maxLength: 80 })
  @IsOptional()
  @Transform(({ value }) => normalizeSlug(value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(80)
  @Matches(CATALOG_SLUG_PATTERN, {
    message: 'slug must contain lowercase alphanumeric words separated by single hyphens',
  })
  slug?: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 500 })
  @IsOptional()
  @ValidateIf((_, val) => val !== null)
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({
    description: 'Set to null to move category to root level',
    nullable: true,
    example: '50000000-0000-4000-8000-000000000001',
  })
  @IsOptional()
  @ValidateIf((_, val) => val !== null)
  @IsUUID()
  parentId?: string | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 100000, example: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  sortOrder?: number;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
