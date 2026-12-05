import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ApiErrorResponseDto, ok } from '../../common/dto/api-response.dto';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { extractRequestAuditMeta } from '../../common/utils/request-context';
import { CheckoutPreviewDto, SubmitCheckoutDto } from './dto/orders.dto';
import { OrdersService } from './orders.service';

@ApiTags('Checkout')
@ApiBearerAuth('supabase-jwt')
@Controller('checkout')
export class CheckoutController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Authoritatively validate cart items, stock, shipping, tax, and order totals',
  })
  @ApiOkResponse({ description: 'Verified checkout summary' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  async previewCheckout(@CurrentUser() user: AuthenticatedUser, @Body() dto: CheckoutPreviewDto) {
    const preview = await this.ordersService.previewCheckout(user, dto);
    return ok(preview);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Atomically place demo order(s), deduct stock, and record simulated demo payment idempotently',
  })
  @ApiCreatedResponse({ description: 'Placed order confirmation(s)' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({
    description:
      'Simulated demo payments are disabled in this environment (DEMO_PAYMENTS_DISABLED)',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async submitCheckout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SubmitCheckoutDto,
    @Req() req: Request,
  ) {
    const result = await this.ordersService.submitCheckout(user, dto, extractRequestAuditMeta(req));
    return ok(result);
  }
}
