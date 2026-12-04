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
import { ApiErrorResponseDto, ok } from '../../common/dto/api-response.dto';
import {
  AuthenticatedUser,
  StoreMembershipContext,
} from '../../common/interfaces/authenticated-user.interface';
import { extractRequestAuditMeta } from '../../common/utils/request-context';
import { CreateVariantDto } from './dto/create-variant.dto';
import { ProductVariantDto } from './dto/product-response.dto';
import { UpdateVariantDto } from './dto/update-variant.dto';
import { VariantsService } from './variants.service';

@ApiTags('Product Variants')
@ApiBearerAuth('supabase-jwt')
@Controller('stores/:storeId/products/:productId/variants')
export class VariantsController {
  constructor(private readonly variantsService: VariantsService) {}

  @Get()
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_READ)
  @ApiOperation({ summary: 'List variants for a store product' })
  @ApiOkResponse({ type: [ProductVariantDto] })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async listVariants(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
  ) {
    const variants = await this.variantsService.listVariants(storeMembership.storeId, productId);
    return ok(variants);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Create a new SKU variant for a store product' })
  @ApiCreatedResponse({ type: ProductVariantDto })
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
    const variant = await this.variantsService.createVariant(
      user.id,
      storeMembership.storeId,
      productId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(variant);
  }

  @Patch(':variantId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Update variant attributes, SKU, pricing, or default flag' })
  @ApiOkResponse({ type: ProductVariantDto })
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
    const variant = await this.variantsService.updateVariant(
      user.id,
      storeMembership.storeId,
      productId,
      variantId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(variant);
  }

  @Delete(':variantId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({
    summary: 'Delete an unreferenced variant (blocks variants with orders or stock movements)',
  })
  @ApiOkResponse({ description: 'Variant deleted' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async deleteVariant(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Param('variantId', new ParseUUIDPipe()) variantId: string,
    @Req() req: Request,
  ) {
    const result = await this.variantsService.deleteVariant(
      user.id,
      storeMembership.storeId,
      productId,
      variantId,
      extractRequestAuditMeta(req),
    );
    return ok(result);
  }
}
