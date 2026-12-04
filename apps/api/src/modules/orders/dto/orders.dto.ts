import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrderStatus, PaymentStatus, RefundStatus, ShipmentStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import type { DemoPaymentOutcome } from '../../payments/payment-gateway.interface';
import type { DisplayPaymentStatus } from '../order-lifecycle';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CheckoutAddressInputDto {
  @ApiPropertyOptional({ example: 'Home' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(40)
  label?: string;

  @ApiProperty({ example: 'Ananya Rao' })
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  recipientName!: string;

  @ApiPropertyOptional({ example: '+91 9876543210' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(24)
  phone?: string;

  @ApiProperty({ example: '42 Indiranagar 12th Main' })
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  line1!: string;

  @ApiPropertyOptional({ example: 'Near Metro Station' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(160)
  line2?: string;

  @ApiProperty({ example: 'Bengaluru' })
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  city!: string;

  @ApiProperty({ example: 'Karnataka' })
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  state!: string;

  @ApiProperty({ example: '560038' })
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(20)
  postalCode!: string;

  @ApiPropertyOptional({ example: 'IN', default: 'IN' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Length(2, 2)
  @Matches(/^[A-Z]{2}$/, { message: 'countryCode must be a 2-letter uppercase ISO country code' })
  countryCode?: string;
}

export class CheckoutPreviewDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Optional store filter for single-store checkout',
  })
  @IsOptional()
  @IsUUID()
  storeId?: string;
}

export class SubmitCheckoutDto {
  @ApiProperty({
    example: 'chk_7f34e8c0-92b1-4a45-817e-2e30a4e32a1b',
    minLength: 8,
    maxLength: 120,
  })
  @Transform(trimString)
  @IsString()
  @MinLength(8)
  @MaxLength(120)
  idempotencyKey!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Saved user address ID' })
  @IsOptional()
  @IsUUID()
  addressId?: string;

  @ApiPropertyOptional({ type: CheckoutAddressInputDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CheckoutAddressInputDto)
  address?: CheckoutAddressInputDto;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  saveAddress?: boolean;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({ enum: ['successful', 'pending', 'failed'], default: 'successful' })
  @IsOptional()
  @IsIn(['successful', 'pending', 'failed'])
  demoPaymentOutcome?: DemoPaymentOutcome;
}

export class CancelOrderDto {
  @ApiPropertyOptional({ maxLength: 400 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(400)
  reason?: string;
}

export class ListCustomerOrdersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: OrderStatus })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;
}

export class ListSellerOrdersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: OrderStatus })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiPropertyOptional({ enum: PaymentStatus })
  @IsOptional()
  @IsEnum(PaymentStatus)
  paymentStatus?: PaymentStatus;

  @ApiPropertyOptional({ description: 'Filter by order number, recipient name, or SKU' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(80)
  q?: string;
}

export class UpdateSellerOrderStatusDto {
  @ApiProperty({ enum: OrderStatus })
  @IsEnum(OrderStatus)
  status!: OrderStatus;

  @ApiPropertyOptional({ maxLength: 400 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(400)
  reason?: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(80)
  carrier?: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  trackingNumber?: string;
}

export interface CheckoutPreviewItemDto {
  cartItemId: string;
  productId: string;
  productTitle: string;
  productSlug: string;
  variantId: string;
  variantTitle: string;
  sku: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  currency: string;
  inStock: boolean;
  availableStock: number | null;
  isAvailable: boolean;
  blockingReason: string | null;
}

export interface CheckoutPreviewStoreGroupDto {
  storeId: string;
  storeName: string;
  storeSlug: string;
  currency: string;
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxTotal: number;
  grandTotal: number;
  items: CheckoutPreviewItemDto[];
}

export interface CheckoutPreviewResponseDto {
  stores: CheckoutPreviewStoreGroupDto[];
  currency: string;
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxTotal: number;
  grandTotal: number;
  freeShippingThreshold: number;
  taxRate: number;
  canCheckout: boolean;
  blockingIssues: string[];
  isSimulatedDemo: boolean;
  demoDisclaimer: string;
}

export interface OrderItemViewDto {
  id: string;
  productId: string | null;
  variantId: string | null;
  productTitle: string;
  variantTitle: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderAddressViewDto {
  type: 'shipping' | 'billing';
  recipientName: string;
  phone: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  countryCode: string;
}

export interface OrderPaymentViewDto {
  id: string;
  provider: string;
  providerPaymentId: string | null;
  amount: number;
  currency: string;
  status: PaymentStatus;
  displayStatus: DisplayPaymentStatus;
  isSimulatedDemo: boolean;
  disclaimer: string;
  createdAt: string;
}

export interface OrderRefundViewDto {
  id: string;
  paymentId: string;
  providerRefundId: string | null;
  amount: number;
  currency: string;
  reason: string | null;
  status: RefundStatus;
  displayStatus: 'refund_pending' | 'refunded' | 'failed';
  isSimulatedDemo: boolean;
  disclaimer: string;
  completedAt: string | null;
  createdAt: string;
}

export interface OrderStatusHistoryViewDto {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actorType: string;
  reason: string | null;
  createdAt: string;
}

export interface OrderShipmentViewDto {
  id: string;
  carrier: string | null;
  trackingNumber: string | null;
  status: ShipmentStatus;
  shippedAt: string | null;
  deliveredAt: string | null;
}

export interface OrderSummaryDto {
  id: string;
  orderNumber: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  displayPaymentStatus: DisplayPaymentStatus;
  refundStatus: RefundStatus | null;
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxTotal: number;
  grandTotal: number;
  currency: string;
  itemCount: number;
  itemsPreview: OrderItemViewDto[];
  canCancel: boolean;
  isSimulatedDemo: boolean;
  placedAt: string;
  cancelledAt: string | null;
  deliveredAt: string | null;
  refundedAt: string | null;
}

export interface OrderDetailDto extends OrderSummaryDto {
  notes: string | null;
  cancellationReason: string | null;
  allowedNextStatuses: readonly OrderStatus[];
  items: OrderItemViewDto[];
  shippingAddress: OrderAddressViewDto | null;
  payment: OrderPaymentViewDto | null;
  refund: OrderRefundViewDto | null;
  shipments: OrderShipmentViewDto[];
  statusHistory: OrderStatusHistoryViewDto[];
  demoDisclaimer: string;
}

export interface CheckoutSubmitResponseDto {
  idempotentReplay: boolean;
  orders: OrderDetailDto[];
  grandTotal: number;
  currency: string;
  isSimulatedDemo: boolean;
  demoDisclaimer: string;
}
