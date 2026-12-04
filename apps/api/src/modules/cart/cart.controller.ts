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
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ApiErrorResponseDto, ok } from '../../common/dto/api-response.dto';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { CartService } from './cart.service';
import { AddCartItemDto, CartResponseDto, MergeCartDto, UpdateCartItemDto } from './dto/cart.dto';

@ApiTags('Shopping Cart')
@ApiBearerAuth('supabase-jwt')
@Controller('cart')
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  @ApiOperation({
    summary: 'Get the authenticated customer persistent cart with live stock and pricing',
  })
  @ApiOkResponse({ type: CartResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  async getCart(@CurrentUser() user: AuthenticatedUser) {
    const cart = await this.cartService.getCart(user);
    return ok(cart);
  }

  @Post('items')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Add a variant to the authenticated customer cart' })
  @ApiOkResponse({ type: CartResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async addItem(@CurrentUser() user: AuthenticatedUser, @Body() dto: AddCartItemDto) {
    const cart = await this.cartService.addItem(user, dto);
    return ok(cart);
  }

  @Patch('items/:itemId')
  @ApiOperation({ summary: 'Update quantity for an item in the customer cart (0 removes item)' })
  @ApiOkResponse({ type: CartResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async updateItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
    @Body() dto: UpdateCartItemDto,
  ) {
    const cart = await this.cartService.updateItemQuantity(user, itemId, dto);
    return ok(cart);
  }

  @Delete('items/:itemId')
  @ApiOperation({ summary: 'Remove an item from the customer cart' })
  @ApiOkResponse({ type: CartResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async removeItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
  ) {
    const cart = await this.cartService.removeItem(user, itemId);
    return ok(cart);
  }

  @Delete()
  @ApiOperation({
    summary: 'Clear all items in the customer cart (optionally scoped to one store)',
  })
  @ApiQuery({ name: 'storeId', required: false })
  @ApiOkResponse({ type: CartResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  async clearCart(
    @CurrentUser() user: AuthenticatedUser,
    @Query('storeId', new ParseUUIDPipe({ optional: true })) storeId?: string,
  ) {
    const cart = await this.cartService.clearCart(user, storeId);
    return ok(cart);
  }

  @Post('merge')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Safely merge guest bag items into the authenticated customer cart' })
  @ApiOkResponse({ type: CartResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  async mergeGuestCart(@CurrentUser() user: AuthenticatedUser, @Body() dto: MergeCartDto) {
    const cart = await this.cartService.mergeGuestCart(user, dto);
    return ok(cart);
  }
}
