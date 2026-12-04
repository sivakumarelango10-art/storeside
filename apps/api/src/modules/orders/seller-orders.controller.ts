import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { OrderStatus } from '@prisma/client';
import type { Request } from 'express';
import { STORE_PERMISSIONS } from '../../common/constants/permissions';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ApiErrorResponseDto, ok, okPaginated } from '../../common/dto/api-response.dto';
import {
  AuthenticatedUser,
  StoreMembershipContext,
} from '../../common/interfaces/authenticated-user.interface';
import { extractRequestAuditMeta } from '../../common/utils/request-context';
import {
  CancelOrderDto,
  ListSellerOrdersQueryDto,
  UpdateSellerOrderStatusDto,
} from './dto/orders.dto';
import { OrdersService } from './orders.service';

@ApiTags('Merchant Orders')
@ApiBearerAuth('supabase-jwt')
@Controller('stores/:storeId/orders')
export class SellerOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @RequirePermissions(STORE_PERMISSIONS.ORDERS_READ)
  @ApiOperation({ summary: 'List paginated orders belonging strictly to the store' })
  @ApiOkResponse({ description: 'Store orders' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listOrders(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Query() query: ListSellerOrdersQueryDto,
  ) {
    const { items, meta } = await this.ordersService.listStoreOrders(
      storeMembership.storeId,
      query,
    );
    return okPaginated(items, meta);
  }

  @Get(':orderId')
  @RequirePermissions(STORE_PERMISSIONS.ORDERS_READ)
  @ApiOperation({
    summary: 'Inspect order items, fulfillment shipping details, and status history',
  })
  @ApiOkResponse({ description: 'Store order details' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getOrder(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
  ) {
    const order = await this.ordersService.getStoreOrder(storeMembership.storeId, orderId);
    return ok(order);
  }

  @Patch(':orderId/status')
  @RequirePermissions(STORE_PERMISSIONS.ORDERS_WRITE)
  @ApiOperation({ summary: 'Advance order along permitted seller lifecycle transitions' })
  @ApiOkResponse({ description: 'Updated order' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Body() dto: UpdateSellerOrderStatusDto,
    @Req() req: Request,
  ) {
    const order = await this.ordersService.updateStoreOrderStatus(
      storeMembership.storeId,
      user.id,
      orderId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(order);
  }

  @Post(':orderId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(STORE_PERMISSIONS.ORDERS_WRITE)
  @ApiOperation({
    summary: 'Cancel an eligible store order and trigger pending demo refund if paid',
  })
  @ApiOkResponse({ description: 'Cancelled order' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async cancelOrder(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Body() dto: CancelOrderDto,
    @Req() req: Request,
  ) {
    const order = await this.ordersService.updateStoreOrderStatus(
      storeMembership.storeId,
      user.id,
      orderId,
      {
        status: OrderStatus.cancelled,
        reason: dto.reason,
      },
      extractRequestAuditMeta(req),
    );
    return ok(order);
  }
}
