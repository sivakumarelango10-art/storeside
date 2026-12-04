import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { InventoryMovementReason } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { trimString } from '../../catalog/catalog.utils';

export enum InventoryAdjustmentOperation {
  restock = 'restock',
  increase = 'increase',
  decrease = 'decrease',
  set = 'set',
}

export const PERMITTED_ADJUSTMENT_REASONS = [
  InventoryMovementReason.restock,
  InventoryMovementReason.adjustment,
  InventoryMovementReason.return,
] as const;

/**
 * Request body for physical stock restock and adjustment operations.
 */
export class AdjustInventoryDto {
  @ApiProperty({
    enum: InventoryAdjustmentOperation,
    example: InventoryAdjustmentOperation.restock,
  })
  @IsEnum(InventoryAdjustmentOperation)
  operation!: InventoryAdjustmentOperation;

  @ApiPropertyOptional({
    type: Number,
    minimum: 1,
    description: 'Positive stock quantity for restock, increase, or decrease operations',
    example: 10,
  })
  @ValidateIf((o: AdjustInventoryDto) => o.operation !== InventoryAdjustmentOperation.set)
  @IsInt()
  @Min(1)
  @Max(1000000)
  quantity?: number;

  @ApiPropertyOptional({
    type: Number,
    minimum: 0,
    description: 'Target physical on-hand count for absolute set corrections',
    example: 15,
  })
  @ValidateIf((o: AdjustInventoryDto) => o.operation === InventoryAdjustmentOperation.set)
  @IsInt()
  @Min(0)
  @Max(1000000)
  targetOnHand?: number;

  @ApiPropertyOptional({
    enum: PERMITTED_ADJUSTMENT_REASONS,
    example: InventoryMovementReason.restock,
  })
  @IsOptional()
  @IsIn(PERMITTED_ADJUSTMENT_REASONS)
  reason?: InventoryMovementReason;

  @ApiPropertyOptional({ type: String, maxLength: 64, example: 'purchase_order' })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  referenceType?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  referenceId?: string;

  @ApiPropertyOptional({ type: String, maxLength: 500, example: 'Supplier shipment #42' })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(500)
  note?: string;
}
