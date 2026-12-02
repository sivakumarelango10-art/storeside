import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { CreateStoreDto } from './dto/create-store.dto';
import { ListStoresQueryDto } from './dto/list-stores-query.dto';
import { StoreSummaryDto } from './dto/store-response.dto';
import { UpdateStoreDto } from './dto/update-store.dto';
import { StoresService } from './stores.service';

@ApiTags('Stores')
@ApiBearerAuth('supabase-jwt')
@Controller('stores')
export class StoresController {
  constructor(private readonly storesService: StoresService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new seller store with owner membership and Starter plan' })
  @ApiCreatedResponse({ type: StoreSummaryDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async createStore(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateStoreDto,
    @Req() req: Request,
  ) {
    const store = await this.storesService.createStore(user.id, dto, extractRequestAuditMeta(req));
    return ok(store);
  }

  @Get()
  @ApiOperation({ summary: 'List stores where the authenticated user is an active member' })
  @ApiOkResponse({ type: [StoreSummaryDto] })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  async listStores(@CurrentUser() user: AuthenticatedUser, @Query() query: ListStoresQueryDto) {
    const { items, meta } = await this.storesService.listUserStores(user.id, query);
    return okPaginated(items, meta);
  }

  @Get(':storeId')
  @RequirePermissions(STORE_PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: 'Get store details, caller role, and active subscription' })
  @ApiOkResponse({ type: StoreSummaryDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getStore(@CurrentStore() storeMembership: StoreMembershipContext) {
    const store = await this.storesService.getStore(storeMembership);
    return ok(store);
  }

  @Patch(':storeId')
  @RequirePermissions(STORE_PERMISSIONS.STORE_WRITE)
  @ApiOperation({ summary: 'Update store metadata and settings' })
  @ApiOkResponse({ type: StoreSummaryDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async updateStore(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Body() dto: UpdateStoreDto,
    @Req() req: Request,
  ) {
    const store = await this.storesService.updateStore(
      user.id,
      storeMembership,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(store);
  }
}
