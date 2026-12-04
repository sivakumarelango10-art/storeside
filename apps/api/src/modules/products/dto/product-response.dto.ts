import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProductStatus } from '@prisma/client';

export class ProductCategorySummaryDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({ type: String })
  slug!: string;

  @ApiProperty({ type: Boolean })
  isActive!: boolean;
}

export class ProductVariantDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String })
  storeId!: string;

  @ApiProperty({ type: String })
  productId!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String })
  sku!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  barcode!: string | null;

  @ApiProperty({ type: String, example: '499.00' })
  price!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '599.00' })
  compareAtPrice!: string | null;

  @ApiProperty({ type: Object })
  options!: Record<string, unknown>;

  @ApiProperty({ type: Boolean })
  isDefault!: boolean;

  @ApiProperty({ type: Boolean })
  isActive!: boolean;

  @ApiProperty({ type: Date })
  createdAt!: Date;

  @ApiProperty({ type: Date })
  updatedAt!: Date;
}

export class ProductMediaDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String })
  storeId!: string;

  @ApiProperty({ type: String })
  productId!: string;

  @ApiProperty({ type: String })
  storagePath!: string;

  @ApiProperty({ type: String })
  publicUrl!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  altText!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  mimeType!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  sizeBytes!: number | null;

  @ApiProperty({ type: Number })
  sortOrder!: number;

  @ApiProperty({ type: Boolean })
  isPrimary!: boolean;

  @ApiProperty({ type: Date })
  createdAt!: Date;

  @ApiProperty({ type: Date })
  updatedAt!: Date;
}

export class ProductSummaryDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String })
  storeId!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String })
  slug!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ enum: ProductStatus })
  status!: ProductStatus;

  @ApiProperty({ type: String, example: '499.00' })
  basePrice!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '599.00' })
  compareAtPrice!: string | null;

  @ApiProperty({ type: String, example: 'INR' })
  currency!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  skuPrefix!: string | null;

  @ApiProperty({ type: Object })
  metadata!: Record<string, unknown>;

  @ApiPropertyOptional({ type: () => ProductMediaDto, nullable: true })
  primaryMedia!: ProductMediaDto | null;

  @ApiProperty({ type: () => [ProductCategorySummaryDto] })
  categories!: ProductCategorySummaryDto[];

  @ApiProperty({ type: Number })
  variantCount!: number;

  @ApiPropertyOptional({ type: Date, nullable: true })
  deletedAt!: Date | null;

  @ApiProperty({ type: Date })
  createdAt!: Date;

  @ApiProperty({ type: Date })
  updatedAt!: Date;
}

export class ProductDetailDto extends ProductSummaryDto {
  @ApiProperty({ type: () => [ProductVariantDto] })
  variants!: ProductVariantDto[];

  @ApiProperty({ type: () => [ProductMediaDto] })
  media!: ProductMediaDto[];
}
