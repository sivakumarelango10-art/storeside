import {
  Body,
  Controller,
  Get,
  Headers,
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
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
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
  CreateReservationGroupDto,
  ExpireReservationsDto,
} from './dto/create-reservation-group.dto';
import {
  ExpireReservationsResultDto,
  StockReservationGroupDto,
} from './dto/inventory-response.dto';
import { ListReservationGroupsQueryDto } from './dto/list-reservation-groups-query.dto';
import { ReservationsService } from './reservations.service';

@ApiTags('Inventory Reservations')
@ApiBearerAuth('supabase-jwt')
@Controller('stores/:storeId/inventory/reservations')
export class ReservationsController {
  constructor(private readonly reservationsService: ReservationsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_WRITE)
  @ApiOperation({
    summary: 'Atomically reserve stock across one or more items with idempotency protection',
  })
  @ApiCreatedResponse({ type: StockReservationGroupDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async createReservationGroup(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Body() dto: CreateReservationGroupDto,
    @Headers('idempotency-key') headerIdempotencyKey: string | undefined,
    @Req() req: Request,
  ) {
    const group = await this.reservationsService.createReservationGroup(
      user.id,
      storeMembership.storeId,
      dto,
      headerIdempotencyKey,
      extractRequestAuditMeta(req),
    );
    return ok(group);
  }

  @Get()
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: 'List stock reservation groups for the store' })
  @ApiOkResponse({ type: [StockReservationGroupDto] })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listReservationGroups(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Query() query: ListReservationGroupsQueryDto,
  ) {
    const { items, meta } = await this.reservationsService.listReservationGroups(
      storeMembership.storeId,
      query,
    );
    return okPaginated(items, meta);
  }

  @Post('expire')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_WRITE)
  @ApiOperation({ summary: 'Expire eligible overdue active reservation groups in the store' })
  @ApiOkResponse({ type: ExpireReservationsResultDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async expireReservationGroups(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Body() dto: ExpireReservationsDto,
    @Req() req: Request,
  ) {
    const result = await this.reservationsService.expireEligibleReservationGroups(
      user.id,
      storeMembership.storeId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(result);
  }

  @Get(':groupId')
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: 'Get reservation group status and line-item details' })
  @ApiOkResponse({ type: StockReservationGroupDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getReservationGroup(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    const group = await this.reservationsService.getReservationGroup(
      storeMembership.storeId,
      groupId,
    );
    return ok(group);
  }

  @Post(':groupId/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_WRITE)
  @ApiOperation({
    summary:
      'Confirm an active reservation group (decrements reserved and on-hand, logs sale movements)',
  })
  @ApiOkResponse({ type: StockReservationGroupDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async confirmReservationGroup(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Req() req: Request,
  ) {
    const group = await this.reservationsService.confirmReservationGroup(
      user.id,
      storeMembership.storeId,
      groupId,
      extractRequestAuditMeta(req),
    );
    return ok(group);
  }

  @Post(':groupId/release')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_WRITE)
  @ApiOperation({
    summary:
      'Release an active reservation group (decrements reserved stock without changing on-hand)',
  })
  @ApiOkResponse({ type: StockReservationGroupDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async releaseReservationGroup(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Req() req: Request,
  ) {
    const group = await this.reservationsService.releaseReservationGroup(
      user.id,
      storeMembership.storeId,
      groupId,
      extractRequestAuditMeta(req),
    );
    return ok(group);
  }
}
