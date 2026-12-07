import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { STORE_PERMISSIONS } from '../../common/constants/permissions';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ok } from '../../common/dto/api-response.dto';
import {
  AuthenticatedUser,
  StoreMembershipContext,
} from '../../common/interfaces/authenticated-user.interface';
import { PaymentRuntimeService } from './payment-runtime.service';
import { CreateMerchantRefundDto } from './payments.dto';
import { RefundLifecycleService } from './refund-lifecycle.service';

@ApiTags('Merchant Payments & Refunds')
@ApiBearerAuth('supabase-jwt')
@Controller('stores/:storeId')
export class MerchantRefundsController {
  constructor(
    private readonly refundLifecycle: RefundLifecycleService,
    private readonly paymentRuntime: PaymentRuntimeService,
  ) {}

  @Post('orders/:orderId/refunds')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(STORE_PERMISSIONS.ORDERS_WRITE)
  @ApiOperation({
    summary: 'Initiate an idempotent full or partial refund for a paid/partially-refunded order',
  })
  async createOrderRefund(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() store: StoreMembershipContext,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Body() dto: CreateMerchantRefundDto,
  ) {
    const res = await this.refundLifecycle.createRefund({
      storeId: store.storeId,
      orderId,
      paymentId: dto.paymentId,
      amount: dto.amount,
      currency: dto.currency,
      reason: dto.reason,
      idempotencyKey: dto.idempotencyKey,
      actorId: user.id,
      expectedStoreMemberUserId: user.id,
    });
    return ok(res);
  }

  @Get('payments/:paymentId')
  @RequirePermissions(STORE_PERMISSIONS.ORDERS_READ)
  @ApiOperation({ summary: 'Inspect payment, events, and refund ledger for a store payment' })
  async getStorePayment(
    @CurrentStore() store: StoreMembershipContext,
    @Param('paymentId', new ParseUUIDPipe()) paymentId: string,
  ) {
    const payment = await this.paymentRuntime.getPaymentForActor({
      paymentId,
      storeId: store.storeId,
    });
    return ok(payment);
  }
}
