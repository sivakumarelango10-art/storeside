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
import { AdminStoresService } from './admin-stores.service';
import { AdminModerationReasonDto, AdminStoresQueryDto } from './dto/admin.dto';

@ApiTags('Platform Admin — Stores')
@ApiBearerAuth('supabase-jwt')
@PlatformAdmin()
@Controller('admin/stores')
export class AdminStoresController {
  constructor(private readonly adminStoresService: AdminStoresService) {}

  @Get()
  @ApiOperation({ summary: 'List all stores across the platform with search and status filters' })
  @ApiOkResponse({ description: 'Paginated platform store list' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listStores(@Query() query: AdminStoresQueryDto) {
    const { items, meta } = await this.adminStoresService.listStores(query);
    return okPaginated(items, meta);
  }

  @Get(':storeId')
  @ApiOperation({ summary: 'Get store detail including owner, members, counts, and subscription' })
  @ApiOkResponse({ description: 'Store detail for platform administration' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getStoreDetail(@Param('storeId', ParseUUIDPipe) storeId: string) {
    const data = await this.adminStoresService.getStoreDetail(storeId);
    return ok(data);
  }

  @Post(':storeId/suspend')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Suspend an active store with mandatory audit trail entry' })
  @ApiOkResponse({ description: 'Updated store detail' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async suspendStore(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() dto: AdminModerationReasonDto,
    @Req() req: Request,
  ) {
    const data = await this.adminStoresService.suspendStore(
      actor.id,
      storeId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(data);
  }

  @Post(':storeId/reactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reactivate a suspended or archived store with mandatory audit entry' })
  @ApiOkResponse({ description: 'Updated store detail' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async reactivateStore(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() dto: AdminModerationReasonDto,
    @Req() req: Request,
  ) {
    const data = await this.adminStoresService.reactivateStore(
      actor.id,
      storeId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(data);
  }
}
