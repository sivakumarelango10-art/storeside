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
import { CreateProductDto } from './dto/create-product.dto';
import { ListProductsQueryDto } from './dto/list-products-query.dto';
import { ProductDetailDto, ProductSummaryDto } from './dto/product-response.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { ProductsService } from './products.service';

@ApiTags('Products')
@ApiBearerAuth('supabase-jwt')
@Controller('stores/:storeId/products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Create a store product, category links, and optional default variant' })
  @ApiCreatedResponse({ type: ProductDetailDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async createProduct(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Body() dto: CreateProductDto,
    @Req() req: Request,
  ) {
    const product = await this.productsService.createProduct(
      user.id,
      storeMembership.storeId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(product);
  }

  @Get()
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_READ)
  @ApiOperation({ summary: 'List seller products with filtering, search, sorting, and pagination' })
  @ApiOkResponse({ type: [ProductSummaryDto] })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listProducts(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Query() query: ListProductsQueryDto,
  ) {
    const { items, meta } = await this.productsService.listProducts(storeMembership.storeId, query);
    return okPaginated(items, meta);
  }

  @Get(':productId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_READ)
  @ApiOperation({ summary: 'Get full seller product details with variants, categories, and media' })
  @ApiOkResponse({ type: ProductDetailDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getProduct(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
  ) {
    const product = await this.productsService.getProduct(storeMembership.storeId, productId);
    return ok(product);
  }

  @Patch(':productId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Update product metadata, status, pricing, or categories' })
  @ApiOkResponse({ type: ProductDetailDto })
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
    const product = await this.productsService.updateProduct(
      user.id,
      storeMembership.storeId,
      productId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(product);
  }

  @Delete(':productId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Soft delete and archive a store product' })
  @ApiOkResponse({ description: 'Product soft-deleted and archived' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async deleteProduct(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Req() req: Request,
  ) {
    const result = await this.productsService.deleteProduct(
      user.id,
      storeMembership.storeId,
      productId,
      extractRequestAuditMeta(req),
    );
    return ok(result);
  }
}
