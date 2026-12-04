import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { PaginationQueryDto, SortOrder } from '../../../common/dto/pagination-query.dto';
import { parseOptionalBooleanQuery, trimString, UUID_PATTERN } from '../../catalog/catalog.utils';

export enum CategoryListView {
  FLAT = 'flat',
  TREE = 'tree',
}

/**
 * Query parameters for listing store categories (`GET /api/v1/stores/:storeId/categories`).
 */
export class ListCategoriesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: CategoryListView, default: CategoryListView.FLAT })
  @IsOptional()
  @IsEnum(CategoryListView)
  view: CategoryListView = CategoryListView.FLAT;

  @ApiPropertyOptional({
    description: 'Filter by parent category UUID, or "root" for top-level categories',
    example: 'root',
  })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @Matches(new RegExp(`^(root|${UUID_PATTERN.source.slice(1, -1)})$`, 'i'), {
    message: 'parentId must be a valid UUID or "root"',
  })
  parentId?: string;

  @ApiPropertyOptional({ type: Boolean, example: true })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBooleanQuery(value))
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ example: 'ceramic', maxLength: 80 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(80)
  search?: string;

  @ApiPropertyOptional({ enum: SortOrder, default: SortOrder.ASC })
  @IsOptional()
  @IsEnum(SortOrder)
  override sortOrder: SortOrder = SortOrder.ASC;
}
