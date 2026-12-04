import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CheckoutSessionStatus, StockReservationStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { normalizeCurrency, trimString } from '../../catalog/catalog.utils';

export const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;
export const COUPON_CODE_PATTERN = /^[A-Z0-9_-]+$/;

function trimOptionalToUndefined(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

export class CheckoutAddressDto {
  @ApiProperty({ example: 'Aarav Sharma', maxLength: 120 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  recipientName!: string;

  @ApiPropertyOptional({ example: '+919876543210', maxLength: 32 })
  @IsOptional()
  @Transform(({ value }) => trimOptionalToUndefined(value))
  @IsString()
  @MinLength(3)
  @MaxLength(32)
  phone?: string;

  @ApiProperty({ example: '42 MG Road', maxLength: 200 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  line1!: string;

  @ApiPropertyOptional({ example: 'Suite 3B', maxLength: 200 })
  @IsOptional()
  @Transform(({ value }) => trimOptionalToUndefined(value))
  @IsString()
  @MaxLength(200)
  line2?: string;

  @ApiProperty({ example: 'Bengaluru', maxLength: 100 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  city!: string;

  @ApiProperty({ example: 'Karnataka', maxLength: 100 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  state!: string;

  @ApiProperty({ example: '560001', maxLength: 32 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  postalCode!: string;

  @ApiProperty({ example: 'IN', maxLength: 2 })
  @Transform(({ value }) => normalizeCurrency(value))
  @IsString()
  @Matches(COUNTRY_CODE_PATTERN, {
    message: 'countryCode must be a valid 2-letter uppercase ISO country code',
  })
  countryCode!: string;
}

export class CreateCheckoutSessionDto {
  @ApiPropertyOptional({
    type: String,
    minLength: 1,
    maxLength: 128,
    description: 'Idempotency key (or pass via Idempotency-Key header)',
    example: 'checkout-attempt-1',
  })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  idempotencyKey?: string;

  @ApiPropertyOptional({ example: 'shopper@example.com', maxLength: 254 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(254)
  customerEmail?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  shippingAddressId?: string;

  @ApiPropertyOptional({ type: () => CheckoutAddressDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CheckoutAddressDto)
  shippingAddress?: CheckoutAddressDto;

  @ApiPropertyOptional({ type: () => CheckoutAddressDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CheckoutAddressDto)
  billingAddress?: CheckoutAddressDto;

  @ApiPropertyOptional({ example: 'SAVE10', maxLength: 64 })
  @IsOptional()
  @Transform(({ value }) => normalizeCurrency(value))
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  @Matches(COUPON_CODE_PATTERN, {
    message: 'couponCode may contain only uppercase letters, digits, underscores, and hyphens',
  })
  couponCode?: string;

  @ApiPropertyOptional({
    type: Boolean,
    default: false,
    description:
      'Explicit customer acknowledgement when cart prices changed since items were added',
  })
  @IsOptional()
  @IsBoolean()
  acknowledgePriceChanges?: boolean;

  @ApiPropertyOptional({
    type: Number,
    minimum: 30,
    maximum: 86400,
    default: 900,
  })
  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(86400)
  ttlSeconds?: number;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(({ value }) => trimOptionalToUndefined(value))
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class CheckoutReservationSummaryDto {
  @ApiProperty({ format: 'uuid' })
  groupId!: string;

  @ApiProperty({ enum: StockReservationStatus })
  status!: StockReservationStatus;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ type: Number })
  itemCount!: number;
}

export class CheckoutSessionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  storeId!: string;

  @ApiProperty({ format: 'uuid' })
  cartId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  customerId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  customerEmail!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  couponId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  couponCode!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  shippingAddressId!: string | null;

  @ApiPropertyOptional({ type: Object, nullable: true })
  shippingAddress!: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: Object, nullable: true })
  billingAddress!: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ type: String, example: '998.00' })
  subtotal!: string;

  @ApiProperty({ type: String, example: '100.00' })
  discountTotal!: string;

  @ApiProperty({ type: String, example: '0.00' })
  taxTotal!: string;

  @ApiProperty({ type: String, example: '0.00' })
  shippingTotal!: string;

  @ApiProperty({ type: String, example: '898.00' })
  grandTotal!: string;

  @ApiProperty({ type: String, example: 'INR' })
  currency!: string;

  @ApiProperty({ enum: CheckoutSessionStatus })
  status!: CheckoutSessionStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  idempotencyKey!: string | null;

  @ApiPropertyOptional({ type: () => CheckoutReservationSummaryDto, nullable: true })
  reservationGroup!: CheckoutReservationSummaryDto | null;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
}
