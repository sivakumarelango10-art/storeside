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
import { ApiErrorResponseDto, ok } from '../../common/dto/api-response.dto';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { extractRequestAuditMeta } from '../../common/utils/request-context';
import { AdminBillingService } from './admin-billing.service';
import { AdminCreatePlanDto, AdminUpdatePlanDto } from './dto/admin.dto';

@ApiTags('Platform Admin — Plans')
@ApiBearerAuth('supabase-jwt')
@PlatformAdmin()
@Controller('admin/plans')
export class AdminPlansController {
  constructor(private readonly billingService: AdminBillingService) {}

  @Get()
  @ApiOperation({ summary: 'List all platform SaaS plans, pricing, and entitlements' })
  @ApiOkResponse({ description: 'List of SaaS plans with entitlements and subscription counts' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listPlans() {
    const data = await this.billingService.listPlans();
    return ok(data);
  }

  @Get(':planId')
  @ApiOperation({ summary: 'Get SaaS plan detail with entitlements and usage counts' })
  @ApiOkResponse({ description: 'Plan detail' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getPlanDetail(@Param('planId', ParseUUIDPipe) planId: string) {
    const data = await this.billingService.getPlanDetail(planId);
    return ok(data);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new SaaS plan with optional entitlements and audit trail' })
  @ApiCreatedResponse({ description: 'Created plan' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async createPlan(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: AdminCreatePlanDto,
    @Req() req: Request,
  ) {
    const data = await this.billingService.createPlan(actor.id, dto, extractRequestAuditMeta(req));
    return ok(data);
  }

  @Patch(':planId')
  @ApiOperation({
    summary:
      'Update SaaS plan pricing, active status, or entitlements (starter plan cannot be deactivated)',
  })
  @ApiOkResponse({ description: 'Updated plan detail' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async updatePlan(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() dto: AdminUpdatePlanDto,
    @Req() req: Request,
  ) {
    const data = await this.billingService.updatePlan(
      actor.id,
      planId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(data);
  }
}
