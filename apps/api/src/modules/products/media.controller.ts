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
import {
  CreateMediaUploadUrlDto,
  MediaUploadUrlResponseDto,
  RegisterMediaDto,
  ReorderMediaDto,
  UpdateMediaDto,
} from './dto/media.dto';
import { ProductMediaDto } from './dto/product-response.dto';
import { MediaService } from './media.service';

@ApiTags('Product Media')
@ApiBearerAuth('supabase-jwt')
@Controller('stores/:storeId/products/:productId/media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Get()
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_READ)
  @ApiOperation({ summary: 'List ordered media items for a store product' })
  @ApiOkResponse({ type: [ProductMediaDto] })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async listMedia(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
  ) {
    const items = await this.mediaService.listMedia(storeMembership.storeId, productId);
    return ok(items);
  }

  @Post('upload-url')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Generate a tenant-scoped Supabase Storage signed upload URL' })
  @ApiCreatedResponse({ type: MediaUploadUrlResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async createUploadUrl(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() dto: CreateMediaUploadUrlDto,
    @Req() req: Request,
  ) {
    const upload = await this.mediaService.createUploadUrl(
      user.id,
      storeMembership.storeId,
      productId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(upload);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Register uploaded product media in the database' })
  @ApiCreatedResponse({ type: ProductMediaDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async registerMedia(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() dto: RegisterMediaDto,
    @Req() req: Request,
  ) {
    const media = await this.mediaService.registerMedia(
      user.id,
      storeMembership.storeId,
      productId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(media);
  }

  @Patch('reorder')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Reorder product media gallery items atomically' })
  @ApiOkResponse({ type: [ProductMediaDto] })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async reorderMedia(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() dto: ReorderMediaDto,
    @Req() req: Request,
  ) {
    const items = await this.mediaService.reorderMedia(
      user.id,
      storeMembership.storeId,
      productId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(items);
  }

  @Patch(':mediaId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Update media altText, sortOrder, or promote primary image' })
  @ApiOkResponse({ type: ProductMediaDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async updateMedia(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
    @Body() dto: UpdateMediaDto,
    @Req() req: Request,
  ) {
    const media = await this.mediaService.updateMedia(
      user.id,
      storeMembership.storeId,
      productId,
      mediaId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(media);
  }

  @Delete(':mediaId')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  @ApiOperation({ summary: 'Delete product media item and clean up Storage object' })
  @ApiOkResponse({ description: 'Media item deleted' })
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
    const result = await this.mediaService.deleteMedia(
      user.id,
      storeMembership.storeId,
      productId,
      mediaId,
      extractRequestAuditMeta(req),
    );
    return ok(result);
  }
}
