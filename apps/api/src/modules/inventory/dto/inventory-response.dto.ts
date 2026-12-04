import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { InventoryMovementReason, ProductStatus, StockReservationStatus } from '@prisma/client';

export class InventoryVariantSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  productId!: string;

  @ApiProperty({ example: 'Matte Black' })
  title!: string;

  @ApiProperty({ example: 'MUG-BLK-350' })
  sku!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  barcode!: string | null;

  @ApiProperty({ type: Boolean })
  isActive!: boolean;

  @ApiProperty({ example: 'Ceramic Coffee Mug' })
  productTitle!: string;

  @ApiProperty({ example: 'ceramic-coffee-mug' })
  productSlug!: string;

  @ApiProperty({ enum: ProductStatus })
  productStatus!: ProductStatus;
}

export class InventoryItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  storeId!: string;

  @ApiProperty({ format: 'uuid' })
  variantId!: string;

  @ApiProperty({ type: Number })
  onHand!: number;

  @ApiProperty({ type: Number })
  reserved!: number;

  @ApiProperty({ type: Number })
  available!: number;

  @ApiProperty({ type: Number })
  lowStockThreshold!: number;

  @ApiProperty({ type: Boolean })
  trackInventory!: boolean;

  @ApiProperty({ type: Boolean })
  isLowStock!: boolean;

  @ApiProperty({ type: Date })
  createdAt!: Date;

  @ApiProperty({ type: Date })
  updatedAt!: Date;

  @ApiPropertyOptional({ type: () => InventoryVariantSummaryDto })
  variant?: InventoryVariantSummaryDto;
}

export class InventoryMovementDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  storeId!: string;

  @ApiProperty({ format: 'uuid' })
  inventoryItemId!: string;

  @ApiProperty({ type: Number })
  delta!: number;

  @ApiProperty({ enum: InventoryMovementReason })
  reason!: InventoryMovementReason;

  @ApiPropertyOptional({ type: String, nullable: true })
  referenceType!: string | null;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  referenceId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  note!: string | null;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  actorId!: string | null;

  @ApiProperty({ type: Date })
  createdAt!: Date;
}

export class InventoryAdjustmentResultDto {
  @ApiProperty({ type: () => InventoryItemDto })
  inventory!: InventoryItemDto;

  @ApiProperty({ type: () => InventoryMovementDto })
  movement!: InventoryMovementDto;
}

export class StockReservationLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  storeId!: string;

  @ApiProperty({ format: 'uuid' })
  groupId!: string;

  @ApiProperty({ format: 'uuid' })
  inventoryItemId!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  variantId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  sku!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  variantTitle!: string | null;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  checkoutSessionId!: string | null;

  @ApiProperty({ type: Number })
  quantity!: number;

  @ApiProperty({ enum: StockReservationStatus })
  status!: StockReservationStatus;

  @ApiProperty({ type: Date })
  expiresAt!: Date;

  @ApiPropertyOptional({ type: Date, nullable: true })
  confirmedAt!: Date | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  releasedAt!: Date | null;

  @ApiProperty({ type: Date })
  createdAt!: Date;

  @ApiProperty({ type: Date })
  updatedAt!: Date;
}

export class StockReservationGroupDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  storeId!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  checkoutSessionId!: string | null;

  @ApiProperty({ type: String })
  idempotencyKey!: string;

  @ApiProperty({ type: String })
  requestFingerprint!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  referenceType!: string | null;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  referenceId!: string | null;

  @ApiProperty({ enum: StockReservationStatus })
  status!: StockReservationStatus;

  @ApiProperty({ type: Date })
  expiresAt!: Date;

  @ApiPropertyOptional({ type: Date, nullable: true })
  confirmedAt!: Date | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  releasedAt!: Date | null;

  @ApiProperty({ type: Date })
  createdAt!: Date;

  @ApiProperty({ type: Date })
  updatedAt!: Date;

  @ApiProperty({ type: () => [StockReservationLineDto] })
  items!: StockReservationLineDto[];
}

export class ExpireReservationsResultDto {
  @ApiProperty({ type: Number })
  expiredGroupCount!: number;

  @ApiProperty({ type: [String] })
  expiredGroupIds!: string[];

  @ApiProperty({ type: () => [StockReservationGroupDto] })
  groups!: StockReservationGroupDto[];

  @ApiPropertyOptional({ type: Number })
  expiredDetachedCheckoutCount?: number;
}
