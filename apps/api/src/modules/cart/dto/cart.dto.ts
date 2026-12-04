import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class AddCartItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  variantId!: string;

  @ApiProperty({ example: 1, minimum: 1, maximum: 99 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;
}

export class UpdateCartItemDto {
  @ApiProperty({ example: 2, minimum: 0, maximum: 99 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(99)
  quantity!: number;
}

export class MergeCartItemInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  variantId!: string;

  @ApiProperty({ example: 1, minimum: 1, maximum: 99 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;

  @ApiPropertyOptional({
    description: 'Informational previous unit price shown in guest bag for drift warning only',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  expectedUnitPrice?: number;
}

export class MergeCartDto {
  @ApiProperty({ type: [MergeCartItemInputDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => MergeCartItemInputDto)
  items!: MergeCartItemInputDto[];
}

export type CartItemAvailabilityStatus =
  'in_stock' | 'low_stock' | 'insufficient_stock' | 'out_of_stock' | 'unavailable';

export class CartLineItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  cartId!: string;

  @ApiProperty()
  storeId!: string;

  @ApiProperty()
  storeName!: string;

  @ApiProperty()
  storeSlug!: string;

  @ApiProperty()
  productId!: string;

  @ApiProperty()
  productTitle!: string;

  @ApiProperty()
  productSlug!: string;

  @ApiProperty()
  variantId!: string;

  @ApiProperty()
  variantTitle!: string;

  @ApiProperty()
  sku!: string;

  @ApiPropertyOptional({ nullable: true })
  imageUrl!: string | null;

  @ApiPropertyOptional({ nullable: true })
  imageAlt!: string | null;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  unitPrice!: number;

  @ApiPropertyOptional({ nullable: true })
  compareAtPrice!: number | null;

  @ApiProperty()
  lineTotal!: number;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  inStock!: boolean;

  @ApiPropertyOptional({ nullable: true })
  availableStock!: number | null;

  @ApiProperty()
  maxQuantity!: number;

  @ApiProperty()
  isAvailable!: boolean;

  @ApiProperty()
  availabilityStatus!: CartItemAvailabilityStatus;

  @ApiPropertyOptional({ nullable: true })
  blockingReason!: string | null;
}

export class CartStoreGroupDto {
  @ApiProperty()
  cartId!: string;

  @ApiProperty()
  storeId!: string;

  @ApiProperty()
  storeName!: string;

  @ApiProperty()
  storeSlug!: string;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  itemCount!: number;

  @ApiProperty()
  subtotal!: number;

  @ApiProperty({ type: [CartLineItemDto] })
  items!: CartLineItemDto[];
}

export class CartWarningDto {
  @ApiPropertyOptional()
  variantId?: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  message!: string;
}

export class CartResponseDto {
  @ApiProperty({ type: [CartStoreGroupDto] })
  stores!: CartStoreGroupDto[];

  @ApiProperty({ type: [CartLineItemDto] })
  items!: CartLineItemDto[];

  @ApiProperty()
  totalQuantity!: number;

  @ApiProperty()
  subtotal!: number;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  hasBlockingIssues!: boolean;

  @ApiProperty({ type: [CartWarningDto] })
  warnings!: CartWarningDto[];
}
