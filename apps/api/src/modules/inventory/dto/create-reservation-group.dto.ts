import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { trimString } from '../../catalog/catalog.utils';

/**
 * Single item quantity requested inside an atomic reservation group.
 */
export class CreateReservationItemDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Inventory item UUID' })
  @IsOptional()
  @IsUUID()
  inventoryItemId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Product variant UUID' })
  @IsOptional()
  @IsUUID()
  variantId?: string;

  @ApiProperty({ type: Number, minimum: 1, example: 2 })
  @IsInt()
  @Min(1)
  @Max(1000000)
  quantity!: number;
}

/**
 * Request body for atomically reserving stock across one or more store variants/inventory items.
 */
export class CreateReservationGroupDto {
  @ApiPropertyOptional({
    type: String,
    minLength: 1,
    maxLength: 128,
    description: 'Idempotency key (or pass via Idempotency-Key header)',
    example: 'reserve-order-123',
  })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  idempotencyKey?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  checkoutSessionId?: string;

  @ApiPropertyOptional({ type: String, maxLength: 64, example: 'cart' })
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

  @ApiPropertyOptional({
    type: Number,
    minimum: 30,
    maximum: 86400,
    default: 900,
    description: 'Hold duration in seconds when expiresAt is not explicitly provided',
  })
  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(86400)
  ttlSeconds?: number;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @IsISO8601()
  expiresAt?: string;

  @ApiProperty({ type: () => [CreateReservationItemDto], minItems: 1, maxItems: 100 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateReservationItemDto)
  items!: CreateReservationItemDto[];
}

/**
 * Request body for sweeping expired active reservation groups in a store.
 */
export class ExpireReservationsDto {
  @ApiPropertyOptional({ type: [String], format: 'uuid', maxItems: 100 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  groupIds?: string[];

  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 100, default: 50 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
