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
  Put,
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
import { AdjustInventoryDto } from './dto/adjust-inventory.dto';
import { InitializeInventoryDto } from './dto/initialize-inventory.dto';
import {
  InventoryAdjustmentResultDto,
  InventoryItemDto,
  InventoryMovementDto,
} from './dto/inventory-response.dto';
import { ListInventoryQueryDto } from './dto/list-inventory-query.dto';
import { ListMovementsQueryDto } from './dto/list-movements-query.dto';
import { UpdateInventorySettingsDto } from './dto/update-inventory-settings.dto';
import { InventoryService } from './inventory.service';

@ApiTags('Inventory')
@ApiBearerAuth('supabase-jwt')
@Controller('stores/:storeId')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Put('variants/:variantId/inventory')
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_WRITE)
  @ApiOperation({ summary: 'Explicitly initialize inventory for an existing product variant' })
  @ApiOkResponse({ type: InventoryItemDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async initializeVariantInventory(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('variantId', new ParseUUIDPipe()) variantId: string,
    @Body() dto: InitializeInventoryDto,
    @Req() req: Request,
  ) {
    const item = await this.inventoryService.initializeVariantInventory(
      user.id,
      storeMembership.storeId,
      variantId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(item);
  }

  @Get('variants/:variantId/inventory')
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: 'Get inventory details for a specific variant in the store' })
  @ApiOkResponse({ type: InventoryItemDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getVariantInventory(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('variantId', new ParseUUIDPipe()) variantId: string,
  ) {
    const item = await this.inventoryService.getVariantInventory(
      storeMembership.storeId,
      variantId,
    );
    return ok(item);
  }

  @Get('inventory')
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_READ)
  @ApiOperation({
    summary: 'List store inventory items with pagination, search, and low-stock filters',
  })
  @ApiOkResponse({ type: [InventoryItemDto] })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listInventory(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Query() query: ListInventoryQueryDto,
  ) {
    const { items, meta } = await this.inventoryService.listInventory(
      storeMembership.storeId,
      query,
    );
    return okPaginated(items, meta);
  }

  @Get('inventory/:inventoryItemId')
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: 'Get a single inventory item by ID' })
  @ApiOkResponse({ type: InventoryItemDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getInventoryItem(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('inventoryItemId', new ParseUUIDPipe()) inventoryItemId: string,
  ) {
    const item = await this.inventoryService.getInventoryItemById(
      storeMembership.storeId,
      inventoryItemId,
    );
    return ok(item);
  }

  @Patch('inventory/:inventoryItemId')
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_WRITE)
  @ApiOperation({ summary: 'Update inventory tracking or low-stock threshold settings' })
  @ApiOkResponse({ type: InventoryItemDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async updateInventorySettings(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('inventoryItemId', new ParseUUIDPipe()) inventoryItemId: string,
    @Body() dto: UpdateInventorySettingsDto,
    @Req() req: Request,
  ) {
    const item = await this.inventoryService.updateInventorySettings(
      user.id,
      storeMembership.storeId,
      inventoryItemId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(item);
  }

  @Post('inventory/:inventoryItemId/adjustments')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_WRITE)
  @ApiOperation({
    summary: 'Apply a physical stock restock or adjustment and append an immutable ledger movement',
  })
  @ApiOkResponse({ type: InventoryAdjustmentResultDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async adjustInventory(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('inventoryItemId', new ParseUUIDPipe()) inventoryItemId: string,
    @Body() dto: AdjustInventoryDto,
    @Req() req: Request,
  ) {
    const result = await this.inventoryService.adjustInventory(
      user.id,
      storeMembership.storeId,
      inventoryItemId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(result);
  }

  @Get('inventory/:inventoryItemId/movements')
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: 'List immutable physical inventory movement history for an item' })
  @ApiOkResponse({ type: [InventoryMovementDto] })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async listMovements(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('inventoryItemId', new ParseUUIDPipe()) inventoryItemId: string,
    @Query() query: ListMovementsQueryDto,
  ) {
    const { items, meta } = await this.inventoryService.listMovements(
      storeMembership.storeId,
      inventoryItemId,
      query,
    );
    return okPaginated(items, meta);
  }
}
