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
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ok } from '../../common/dto/api-response.dto';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { PaymentRuntimeService } from './payment-runtime.service';
import { CancelPaymentDto, InitiatePaymentDto } from './payments.dto';

@ApiTags('Payments')
@ApiBearerAuth('supabase-jwt')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentRuntime: PaymentRuntimeService) {}

  @Post('initiate')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Idempotently initiate a checkout-session or order payment' })
  async initiatePayment(@CurrentUser() user: AuthenticatedUser, @Body() dto: InitiatePaymentDto) {
    const res = await this.paymentRuntime.initiatePayment({
      storeId: dto.storeId,
      checkoutSessionId: dto.checkoutSessionId,
      orderId: dto.orderId ?? null,
      provider: dto.provider,
      idempotencyKey: dto.idempotencyKey,
      amount: dto.amount,
      currency: dto.currency,
      actorId: user.id,
      expectedUserId: user.id,
      demoOutcome: dto.demoOutcome,
      queueOutbox: true,
    });
    return ok(res);
  }

  @Get(':paymentId')
  @ApiOperation({ summary: 'Retrieve payment lifecycle status and events for the owner' })
  async getPayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('paymentId', new ParseUUIDPipe()) paymentId: string,
  ) {
    const payment = await this.paymentRuntime.getPaymentForActor({
      paymentId,
      expectedUserId: user.id,
    });
    return ok(payment);
  }

  @Post(':paymentId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel an unpaid or pending payment before capture' })
  async cancelPayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('paymentId', new ParseUUIDPipe()) paymentId: string,
    @Body() dto: CancelPaymentDto,
  ) {
    const payment = await this.paymentRuntime.cancelPayment({
      paymentId,
      actorId: user.id,
      expectedUserId: user.id,
      reason: dto.reason,
    });
    return ok(payment);
  }
}
