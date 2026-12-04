import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Serialized category representation returned by seller and storefront APIs.
 */
export class CategoryDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String })
  storeId!: string;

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

  @ApiProperty({ type: Boolean })
  isActive!: boolean;

  @ApiProperty({ type: Date })
  createdAt!: Date;

  @ApiProperty({ type: Date })
  updatedAt!: Date;

  @ApiPropertyOptional({ type: () => [CategoryDto] })
  children?: CategoryDto[];
}
