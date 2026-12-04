import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { OptionalAuth } from '../../common/decorators/optional-auth.decorator';
import { ok } from '../../common/dto/api-response.dto';
import {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../../common/interfaces/authenticated-user.interface';
import { extractRequestAuditMeta } from '../../common/utils/request-context';
import { StorefrontCartService } from './storefront-cart.service';
import {
  StorefrontAddCartItemDto,
  StorefrontCartMergeResponseDto,
  StorefrontCartResponseDto,
  StorefrontUpdateCartItemDto,
} from './dto/storefront-cart.dto';

@ApiTags('Storefront Cart')
@Controller('storefront/:storeSlug/carts')
export class StorefrontCartController {
  constructor(private readonly cartService: StorefrontCartService) {}

  @Post()
  @OptionalAuth()
  @ApiBearerAuth()
  @ApiHeader({ name: 'X-Cart-Session', required: false, description: 'Guest cart session token' })
  @ApiParam({ name: 'storeSlug', type: String })
  @ApiOperation({
    summary: 'Get or create an active storefront cart for a customer or guest session',
  })
  async getOrCreateCart(
    @Param('storeSlug') storeSlug: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Headers('x-cart-session') sessionHeader: string | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ data: StorefrontCartResponseDto }> {
    const cart = await this.cartService.getOrCreateCart(
      storeSlug,
      user,
      sessionHeader,
      extractRequestAuditMeta(req),
    );
    return ok(cart);
  }

  @Get('current')
  @OptionalAuth()
  @ApiBearerAuth()
  @ApiHeader({ name: 'X-Cart-Session', required: false, description: 'Guest cart session token' })
  @ApiParam({ name: 'storeSlug', type: String })
  @ApiOperation({
    summary: 'Fetch the current active cart with live price and inventory evaluation',
  })
  async getCurrentCart(
    @Param('storeSlug') storeSlug: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Headers('x-cart-session') sessionHeader: string | undefined,
  ): Promise<{ data: StorefrontCartResponseDto }> {
    const cart = await this.cartService.getCurrentCart(storeSlug, user, sessionHeader);
    return ok(cart);
  }

  @Post('current/items')
  @OptionalAuth()
  @ApiBearerAuth()
  @ApiHeader({ name: 'X-Cart-Session', required: false, description: 'Guest cart session token' })
  @ApiParam({ name: 'storeSlug', type: String })
  @ApiOperation({ summary: 'Add a product variant quantity to the current cart' })
  async addItem(
    @Param('storeSlug') storeSlug: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Headers('x-cart-session') sessionHeader: string | undefined,
    @Body() dto: StorefrontAddCartItemDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ data: StorefrontCartResponseDto }> {
    const cart = await this.cartService.addItem(
      storeSlug,
      user,
      sessionHeader,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(cart);
  }

  @Patch('current/items/:itemId')
  @OptionalAuth()
  @ApiBearerAuth()
  @ApiHeader({ name: 'X-Cart-Session', required: false, description: 'Guest cart session token' })
  @ApiParam({ name: 'storeSlug', type: String })
  @ApiParam({ name: 'itemId', format: 'uuid' })
  @ApiOperation({ summary: 'Update a cart line item quantity' })
  async updateItemQuantity(
    @Param('storeSlug') storeSlug: string,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Headers('x-cart-session') sessionHeader: string | undefined,
    @Body() dto: StorefrontUpdateCartItemDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ data: StorefrontCartResponseDto }> {
    const cart = await this.cartService.updateItemQuantity(
      storeSlug,
      user,
      sessionHeader,
      itemId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(cart);
  }

  @Delete('current/items/:itemId')
  @OptionalAuth()
  @ApiBearerAuth()
  @ApiHeader({ name: 'X-Cart-Session', required: false, description: 'Guest cart session token' })
  @ApiParam({ name: 'storeSlug', type: String })
  @ApiParam({ name: 'itemId', format: 'uuid' })
  @ApiOperation({ summary: 'Remove a line item from the current cart' })
  async removeItem(
    @Param('storeSlug') storeSlug: string,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Headers('x-cart-session') sessionHeader: string | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ data: StorefrontCartResponseDto }> {
    const cart = await this.cartService.removeItem(
      storeSlug,
      user,
      sessionHeader,
      itemId,
      extractRequestAuditMeta(req),
    );
    return ok(cart);
  }

  @Delete('current')
  @OptionalAuth()
  @ApiBearerAuth()
  @ApiHeader({ name: 'X-Cart-Session', required: false, description: 'Guest cart session token' })
  @ApiParam({ name: 'storeSlug', type: String })
  @ApiOperation({ summary: 'Remove all items from the current cart' })
  async clearCart(
    @Param('storeSlug') storeSlug: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Headers('x-cart-session') sessionHeader: string | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ data: StorefrontCartResponseDto }> {
    const cart = await this.cartService.clearCart(
      storeSlug,
      user,
      sessionHeader,
      extractRequestAuditMeta(req),
    );
    return ok(cart);
  }

  @Post('merge')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiHeader({
    name: 'X-Cart-Session',
    required: true,
    description: 'Guest cart session token to merge',
  })
  @ApiParam({ name: 'storeSlug', type: String })
  @ApiOperation({ summary: 'Merge a guest cart into the authenticated customer cart' })
  async mergeGuestCart(
    @Param('storeSlug') storeSlug: string,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('x-cart-session') sessionHeader: string | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ data: StorefrontCartMergeResponseDto }> {
    const merged = await this.cartService.mergeGuestCart(
      storeSlug,
      user,
      sessionHeader,
      extractRequestAuditMeta(req),
    );
    return ok(merged);
  }
}
