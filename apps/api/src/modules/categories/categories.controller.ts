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
import { StoreRole } from '@prisma/client';
import type { Request } from 'express';
import { STORE_PERMISSIONS } from '../../common/constants/permissions';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { StoreRoles } from '../../common/decorators/store-roles.decorator';
import { ApiErrorResponseDto, ok, okPaginated } from '../../common/dto/api-response.dto';
import {
  AuthenticatedUser,
  StoreMembershipContext,
} from '../../common/interfaces/authenticated-user.interface';
import { extractRequestAuditMeta } from '../../common/utils/request-context';
import { CategoriesService } from './categories.service';
import { CategoryDto } from './dto/category-response.dto';
import { CreateCategoryDto } from './dto/create-category.dto';
import { ListCategoriesQueryDto } from './dto/list-categories-query.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

@ApiTags('Categories')
@ApiBearerAuth('supabase-jwt')
@Controller('stores/:storeId/categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @StoreRoles(StoreRole.owner, StoreRole.manager)
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Create a store category or subcategory (owner/manager only)' })
  @ApiCreatedResponse({ type: CategoryDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async createCategory(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Body() dto: CreateCategoryDto,
    @Req() req: Request,
  ) {
    const category = await this.categoriesService.createCategory(
      user.id,
      storeMembership.storeId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(category);
  }

  @Get()
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_READ)
  @ApiOperation({ summary: 'List store categories as flat paginated rows or nested hierarchy' })
  @ApiOkResponse({ type: [CategoryDto] })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listCategories(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Query() query: ListCategoriesQueryDto,
  ) {
    const { items, meta } = await this.categoriesService.listCategories(
      storeMembership.storeId,
      query,
    );
    return okPaginated(items, meta);
  }

  @Get(':categoryId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_READ)
  @ApiOperation({ summary: 'Get category details and direct child subcategories' })
  @ApiOkResponse({ type: CategoryDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getCategory(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('categoryId', new ParseUUIDPipe()) categoryId: string,
  ) {
    const category = await this.categoriesService.getCategory(storeMembership.storeId, categoryId);
    return ok(category);
  }

  @Patch(':categoryId')
  @StoreRoles(StoreRole.owner, StoreRole.manager)
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Update category details or parent placement (owner/manager only)' })
  @ApiOkResponse({ type: CategoryDto })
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
    const category = await this.categoriesService.updateCategory(
      user.id,
      storeMembership.storeId,
      categoryId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(category);
  }

  @Delete(':categoryId')
  @StoreRoles(StoreRole.owner, StoreRole.manager)
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Delete a store category and detach its child categories' })
  @ApiOkResponse({ description: 'Category deleted' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async deleteCategory(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('categoryId', new ParseUUIDPipe()) categoryId: string,
    @Req() req: Request,
  ) {
    const result = await this.categoriesService.deleteCategory(
      user.id,
      storeMembership.storeId,
      categoryId,
      extractRequestAuditMeta(req),
    );
    return ok(result);
  }
}
