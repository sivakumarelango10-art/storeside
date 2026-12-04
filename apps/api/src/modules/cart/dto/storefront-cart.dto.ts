import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CartStatus } from '@prisma/client';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

export class StorefrontAddCartItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  variantId!: string;

  @ApiProperty({ type: Number, minimum: 1, maximum: 1000, example: 1 })
  @IsInt()
  @Min(1)
  @Max(1000)
  quantity!: number;
}

export class StorefrontUpdateCartItemDto {
  @ApiProperty({ type: Number, minimum: 1, maximum: 1000, example: 2 })
  @IsInt()
  @Min(1)
  @Max(1000)
  quantity!: number;
}

export class StorefrontCartItemResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  variantId!: string;

  @ApiProperty({ format: 'uuid' })
  productId!: string;

  @ApiProperty({ type: String })
  productTitle!: string;

  @ApiProperty({ type: String })
  productSlug!: string;

  @ApiProperty({ type: String })
  variantTitle!: string;

  @ApiProperty({ type: String })
  sku!: string;

  @ApiProperty({ type: Number })
  quantity!: number;

  @ApiPropertyOptional({ type: String, nullable: true, example: '499.00' })
  unitPriceSnapshot!: string | null;

  @ApiProperty({ type: String, example: '499.00' })
  currentUnitPrice!: string;

  @ApiProperty({ type: Boolean })
  priceChanged!: boolean;

  @ApiProperty({ type: String, example: '998.00' })
  lineTotal!: string;

  @ApiProperty({ type: Boolean })
  trackInventory!: boolean;

  @ApiPropertyOptional({ type: Number, nullable: true })
  availableQuantity!: number | null;

  @ApiProperty({ type: Boolean })
  isAvailable!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  unavailableReason!: string | null;
}

export class StorefrontCartResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  storeId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  customerId!: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Server-issued guest cart session token sent in subsequent X-Cart-Session headers',
  })
  sessionToken!: string | null;

  @ApiProperty({ type: String, example: 'INR' })
  currency!: string;

  @ApiProperty({ enum: CartStatus })
  status!: CartStatus;

  @ApiProperty({ type: () => [StorefrontCartItemResponseDto] })
  items!: StorefrontCartItemResponseDto[];

  @ApiProperty({ type: Number })
  itemCount!: number;

  @ApiProperty({ type: Number })
  totalQuantity!: number;

  @ApiProperty({ type: String, example: '998.00' })
  subtotal!: string;

  @ApiProperty({ type: Boolean })
  hasPriceChanges!: boolean;

  @ApiProperty({ type: Boolean })
  hasUnavailableItems!: boolean;

  @ApiProperty({ type: Boolean })
  canCheckout!: boolean;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  expiresAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
}

export class StorefrontCartMergeResponseDto {
  @ApiProperty({ type: () => StorefrontCartResponseDto })
  cart!: StorefrontCartResponseDto;

  @ApiProperty({ type: Number })
  mergedItemCount!: number;

  @ApiProperty({ type: Number })
  skippedInactiveCount!: number;
}
