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
import { PlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import { ApiErrorResponseDto, ok, okPaginated } from '../../common/dto/api-response.dto';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { extractRequestAuditMeta } from '../../common/utils/request-context';
import { AdminBillingService } from './admin-billing.service';
import {
  AdminCreateSubscriptionDto,
  AdminSubscriptionsQueryDto,
  AdminUpdateSubscriptionDto,
} from './dto/admin.dto';

@ApiTags('Platform Admin — Subscriptions')
@ApiBearerAuth('supabase-jwt')
@PlatformAdmin()
@Controller('admin/subscriptions')
export class AdminSubscriptionsController {
  constructor(private readonly billingService: AdminBillingService) {}

  @Get()
  @ApiOperation({ summary: 'List merchant store subscriptions with status and plan filters' })
  @ApiOkResponse({ description: 'Paginated subscription list' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listSubscriptions(@Query() query: AdminSubscriptionsQueryDto) {
    const { items, meta } = await this.billingService.listSubscriptions(query);
    return okPaginated(items, meta);
  }

  @Get(':subscriptionId')
  @ApiOperation({ summary: 'Get store subscription detail, expiry dates, and plan entitlements' })
  @ApiOkResponse({ description: 'Subscription detail' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getSubscriptionDetail(@Param('subscriptionId', ParseUUIDPipe) subscriptionId: string) {
    const data = await this.billingService.getSubscriptionDetail(subscriptionId);
    return ok(data);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Assign a new subscription to a store without conflicting live subscriptions',
  })
  @ApiCreatedResponse({ description: 'Created subscription' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async createSubscription(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: AdminCreateSubscriptionDto,
    @Req() req: Request,
  ) {
    const data = await this.billingService.createSubscription(
      actor.id,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(data);
  }

  @Patch(':subscriptionId')
  @ApiOperation({
    summary: 'Update subscription plan, lifecycle status, or period end with mandatory audit entry',
  })
  @ApiOkResponse({ description: 'Updated subscription detail' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async updateSubscription(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('subscriptionId', ParseUUIDPipe) subscriptionId: string,
    @Body() dto: AdminUpdateSubscriptionDto,
    @Req() req: Request,
  ) {
    const data = await this.billingService.updateSubscription(
      actor.id,
      subscriptionId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(data);
  }
}
