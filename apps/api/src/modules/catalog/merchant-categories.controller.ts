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
import { CatalogService } from './catalog.service';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/merchant-category.dto';

@ApiTags('Merchant Categories')
@ApiBearerAuth('supabase-jwt')
@Controller('stores/:storeId/categories')
export class MerchantCategoriesController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get()
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_READ)
  @ApiOperation({ summary: 'List categories belonging to the store' })
  @ApiOkResponse({ description: 'Store categories' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listCategories(@CurrentStore() storeMembership: StoreMembershipContext) {
    const categories = await this.catalogService.listMerchantCategories(storeMembership.storeId);
    return ok(categories);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Create a new store category' })
  @ApiCreatedResponse({ description: 'Created category' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async createCategory(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Body() dto: CreateCategoryDto,
    @Req() req: Request,
  ) {
    const category = await this.catalogService.createCategory(
      storeMembership.storeId,
      user.id,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(category);
  }

  @Patch(':categoryId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Update a store category' })
  @ApiOkResponse({ description: 'Updated category' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async updateCategory(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('categoryId', new ParseUUIDPipe()) categoryId: string,
    @Body() dto: UpdateCategoryDto,
    @Req() req: Request,
  ) {
    const category = await this.catalogService.updateCategory(
      storeMembership.storeId,
      categoryId,
      user.id,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(category);
  }

  @Delete(':categoryId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Delete a store category' })
  @ApiOkResponse({ description: 'Deleted category ID' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async deleteCategory(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('categoryId', new ParseUUIDPipe()) categoryId: string,
    @Req() req: Request,
  ) {
    const result = await this.catalogService.deleteCategory(
      storeMembership.storeId,
      categoryId,
      user.id,
      extractRequestAuditMeta(req),
    );
    return ok(result);
  }
}
