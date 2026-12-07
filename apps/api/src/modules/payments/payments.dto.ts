import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from 'class-validator';
import { DemoPaymentOutcome } from './payment-gateway.interface';

export class InitiatePaymentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  storeId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  checkoutSessionId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  orderId?: string;

  @ApiProperty({ example: 'razorpay' })
  @IsString()
  @MaxLength(40)
  provider!: string;

  @ApiProperty({ example: 'pay_idem_123' })
  @IsString()
  @MaxLength(160)
  idempotencyKey!: string;

  @ApiProperty({ example: 1149 })
  @IsNumber({ maxDecimalPlaces: 3 })
  @IsPositive()
  amount!: number;

  @ApiProperty({ example: 'INR' })
  @IsString()
  @Length(3, 3)
  currency!: string;

  @ApiPropertyOptional({ enum: ['successful', 'pending', 'failed'] })
  @IsOptional()
  @IsIn(['successful', 'pending', 'failed'])
  demoOutcome?: DemoPaymentOutcome;
}

export class CancelPaymentDto {
  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class CreateMerchantRefundDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Explicit payment ID when order has multiple payments',
  })
  @IsOptional()
  @IsUUID()
  paymentId?: string;

  @ApiProperty({ example: 250 })
  @IsNumber({ maxDecimalPlaces: 3 })
  @IsPositive()
  amount!: number;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string;

  @ApiProperty({ example: 'refund_idem_123' })
  @IsString()
  @MaxLength(160)
  idempotencyKey!: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
