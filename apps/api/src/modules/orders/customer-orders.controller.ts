import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ApiErrorResponseDto, ok, okPaginated } from '../../common/dto/api-response.dto';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { extractRequestAuditMeta } from '../../common/utils/request-context';
import { CancelOrderDto, ListCustomerOrdersQueryDto } from './dto/orders.dto';
import { OrdersService } from './orders.service';

@ApiTags('Customer Orders')
@ApiBearerAuth('supabase-jwt')
@Controller('orders')
export class CustomerOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @ApiOperation({ summary: 'List paginated orders owned by the authenticated customer' })
  @ApiOkResponse({ description: 'Customer order history' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  async listOrders(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListCustomerOrdersQueryDto,
  ) {
    const { items, meta } = await this.ordersService.listCustomerOrders(user.id, query);
    return okPaginated(items, meta);
  }

  @Get(':orderId')
  @ApiOperation({ summary: 'View full details of an order owned by the authenticated customer' })
  @ApiOkResponse({ description: 'Order detail with status history and demo payment/refund status' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
  ) {
    const order = await this.ordersService.getCustomerOrder(user.id, orderId);
    return ok(order);
  }

  @Post(':orderId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Cancel an eligible customer order, restore inventory, and initiate pending demo refund if paid',
  })
  @ApiOkResponse({ description: 'Updated cancelled order' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async cancelOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Body() dto: CancelOrderDto,
    @Req() req: Request,
  ) {
    const order = await this.ordersService.cancelCustomerOrder(
      user.id,
      orderId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(order);
  }

  @Get(':orderId/refund')
  @ApiOperation({
    summary: 'Check payment and simulated demo refund progress for a customer order',
  })
  @ApiOkResponse({ description: 'Payment & refund progress' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getOrderRefund(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
  ) {
    const status = await this.ordersService.getCustomerOrderRefund(user.id, orderId);
    return ok(status);
  }
}
