import {
  Body,
  Controller,
  Delete,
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
import { CatalogService } from './catalog.service';
import {
  CreateProductDto,
  ListMerchantProductsQueryDto,
  UpdateProductDto,
} from './dto/merchant-product.dto';
import {
  CreateMediaUploadUrlDto,
  RegisterProductMediaDto,
  UpdateProductMediaDto,
} from './dto/product-media.dto';
import {
  AdjustInventoryDto,
  CreateVariantDto,
  UpdateInventorySettingsDto,
  UpdateVariantDto,
} from './dto/variant-inventory.dto';

@ApiTags('Merchant Catalog')
@ApiBearerAuth('supabase-jwt')
@Controller('stores/:storeId/products')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  // ==========================================================================
  // Products
  // ==========================================================================

  @Get()
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_READ)
  @ApiOperation({ summary: 'List non-deleted products belonging to the store' })
  @ApiOkResponse({ description: 'Paginated store products' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listProducts(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Query() query: ListMerchantProductsQueryDto,
  ) {
    const { items, meta } = await this.catalogService.listMerchantProducts(
      storeMembership.storeId,
      query,
    );
    return okPaginated(items, meta);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Create a product in the store' })
  @ApiCreatedResponse({ description: 'Created product' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async createProduct(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Body() dto: CreateProductDto,
    @Req() req: Request,
  ) {
    const product = await this.catalogService.createProduct(
      storeMembership.storeId,
      user.id,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(product);
  }

  @Get(':productId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_READ)
  @ApiOperation({ summary: 'Get a single store product with variants, inventory, and media' })
  @ApiOkResponse({ description: 'Product details' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getProduct(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
  ) {
    const product = await this.catalogService.getMerchantProduct(
      storeMembership.storeId,
      productId,
    );
    return ok(product);
  }

  @Patch(':productId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Update a store product' })
  @ApiOkResponse({ description: 'Updated product' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async updateProduct(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() dto: UpdateProductDto,
    @Req() req: Request,
  ) {
    const product = await this.catalogService.updateProduct(
      storeMembership.storeId,
      productId,
      user.id,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(product);
  }

  @Delete(':productId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Soft-delete a store product' })
  @ApiOkResponse({ description: 'Soft-deleted product timestamp and ID' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async deleteProduct(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Req() req: Request,
  ) {
    const result = await this.catalogService.deleteProduct(
      storeMembership.storeId,
      productId,
      user.id,
      extractRequestAuditMeta(req),
    );
    return ok(result);
  }

  // ==========================================================================
  // Variants
  // ==========================================================================

  @Post(':productId/variants')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Create a product variant with initial inventory' })
  @ApiCreatedResponse({ description: 'Created variant' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async createVariant(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() dto: CreateVariantDto,
    @Req() req: Request,
  ) {
    const variant = await this.catalogService.createVariant(
      storeMembership.storeId,
      productId,
      user.id,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(variant);
  }

  @Patch(':productId/variants/:variantId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Update a product variant' })
  @ApiOkResponse({ description: 'Updated variant' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async updateVariant(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Param('variantId', new ParseUUIDPipe()) variantId: string,
    @Body() dto: UpdateVariantDto,
    @Req() req: Request,
  ) {
    const variant = await this.catalogService.updateVariant(
      storeMembership.storeId,
      productId,
      variantId,
      user.id,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(variant);
  }

  @Delete(':productId/variants/:variantId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Delete a product variant' })
  @ApiOkResponse({ description: 'Deleted variant ID' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async deleteVariant(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Param('variantId', new ParseUUIDPipe()) variantId: string,
    @Req() req: Request,
  ) {
    const result = await this.catalogService.deleteVariant(
      storeMembership.storeId,
      productId,
      variantId,
      user.id,
      extractRequestAuditMeta(req),
    );
    return ok(result);
  }

  // ==========================================================================
  // Inventory
  // ==========================================================================

  @Get(':productId/variants/:variantId/inventory')
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: 'Get variant stock levels and recent movement ledger' })
  @ApiOkResponse({ description: 'Variant inventory and movements' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getInventory(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Param('variantId', new ParseUUIDPipe()) variantId: string,
  ) {
    const inventory = await this.catalogService.getVariantInventory(
      storeMembership.storeId,
      productId,
      variantId,
    );
    return ok(inventory);
  }

  @Post(':productId/variants/:variantId/inventory/adjust')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_WRITE)
  @ApiOperation({ summary: 'Adjust variant stock atomically and record ledger movement' })
  @ApiOkResponse({ description: 'Updated inventory item' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async adjustInventory(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Param('variantId', new ParseUUIDPipe()) variantId: string,
    @Body() dto: AdjustInventoryDto,
    @Req() req: Request,
  ) {
    const inventory = await this.catalogService.adjustVariantInventory(
      storeMembership.storeId,
      productId,
      variantId,
      user.id,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(inventory);
  }

  @Patch(':productId/variants/:variantId/inventory')
  @RequirePermissions(STORE_PERMISSIONS.INVENTORY_WRITE)
  @ApiOperation({ summary: 'Update variant inventory tracking settings' })
  @ApiOkResponse({ description: 'Updated inventory settings' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async updateInventorySettings(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Param('variantId', new ParseUUIDPipe()) variantId: string,
    @Body() dto: UpdateInventorySettingsDto,
    @Req() req: Request,
  ) {
    const inventory = await this.catalogService.updateVariantInventorySettings(
      storeMembership.storeId,
      productId,
      variantId,
      user.id,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(inventory);
  }

  // ==========================================================================
  // Product Media (Supabase Storage `product-media`)
  // ==========================================================================

  @Post(':productId/media/upload-url')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Generate a scoped signed upload URL for product media' })
  @ApiOkResponse({ description: 'Signed upload URL and target storage path' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async createMediaUploadUrl(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() dto: CreateMediaUploadUrlDto,
  ) {
    const upload = await this.catalogService.createProductMediaUploadUrl(
      storeMembership.storeId,
      productId,
      dto,
    );
    return ok(upload);
  }

  @Post(':productId/media')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Attach uploaded product media metadata to a product' })
  @ApiCreatedResponse({ description: 'Created product media record' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async registerMedia(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() dto: RegisterProductMediaDto,
    @Req() req: Request,
  ) {
    const media = await this.catalogService.registerProductMedia(
      storeMembership.storeId,
      productId,
      user.id,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(media);
  }

  @Patch(':productId/media/:mediaId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Update product media ordering, alt text, or primary selection' })
  @ApiOkResponse({ description: 'Updated media record' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async updateMedia(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
    @Body() dto: UpdateProductMediaDto,
    @Req() req: Request,
  ) {
    const media = await this.catalogService.updateProductMedia(
      storeMembership.storeId,
      productId,
      mediaId,
      user.id,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(media);
  }

  @Delete(':productId/media/:mediaId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Delete product media record and best-effort remove stored object' })
  @ApiOkResponse({ description: 'Deleted media ID' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async deleteMedia(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
    @Req() req: Request,
  ) {
    const result = await this.catalogService.deleteProductMedia(
      storeMembership.storeId,
      productId,
      mediaId,
      user.id,
      extractRequestAuditMeta(req),
    );
    return ok(result);
  }
}
