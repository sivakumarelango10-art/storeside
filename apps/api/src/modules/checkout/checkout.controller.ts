import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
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
import { CheckoutService } from './checkout.service';
import { CheckoutSessionResponseDto, CreateCheckoutSessionDto } from './dto/checkout.dto';

@ApiTags('Storefront Checkout')
@Controller('storefront/:storeSlug/checkout/sessions')
export class StorefrontCheckoutController {
  constructor(private readonly checkoutService: CheckoutService) {}

  @Post()
  @OptionalAuth()
  @ApiBearerAuth()
  @ApiHeader({ name: 'X-Cart-Session', required: false, description: 'Guest cart session token' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Unique idempotency key for checkout session creation',
  })
  @ApiParam({ name: 'storeSlug', type: String })
  @ApiOperation({
    summary:
      'Create an idempotent checkout session with atomic stock reservation and server pricing',
  })
  async createCheckoutSession(
    @Param('storeSlug') storeSlug: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Headers('x-cart-session') sessionHeader: string | undefined,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Body() dto: CreateCheckoutSessionDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ data: CheckoutSessionResponseDto }> {
    const session = await this.checkoutService.createCheckoutSession(
      storeSlug,
      user,
      sessionHeader,
      idempotencyKeyHeader,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(session);
  }

  @Get(':checkoutSessionId')
  @OptionalAuth()
  @ApiBearerAuth()
  @ApiHeader({ name: 'X-Cart-Session', required: false, description: 'Guest cart session token' })
  @ApiParam({ name: 'storeSlug', type: String })
  @ApiParam({ name: 'checkoutSessionId', format: 'uuid' })
  @ApiOperation({ summary: 'Retrieve an owned checkout session with live expiry status' })
  async getCheckoutSession(
    @Param('storeSlug') storeSlug: string,
    @Param('checkoutSessionId', new ParseUUIDPipe()) checkoutSessionId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Headers('x-cart-session') sessionHeader: string | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ data: CheckoutSessionResponseDto }> {
    const session = await this.checkoutService.getCheckoutSession(
      storeSlug,
      user,
      sessionHeader,
      checkoutSessionId,
      extractRequestAuditMeta(req),
    );
    return ok(session);
  }

  @Post(':checkoutSessionId/cancel')
  @HttpCode(HttpStatus.OK)
  @OptionalAuth()
  @ApiBearerAuth()
  @ApiHeader({ name: 'X-Cart-Session', required: false, description: 'Guest cart session token' })
  @ApiParam({ name: 'storeSlug', type: String })
  @ApiParam({ name: 'checkoutSessionId', format: 'uuid' })
  @ApiOperation({ summary: 'Cancel an open checkout session and release any held inventory' })
  async cancelCheckoutSession(
    @Param('storeSlug') storeSlug: string,
    @Param('checkoutSessionId', new ParseUUIDPipe()) checkoutSessionId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Headers('x-cart-session') sessionHeader: string | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ data: CheckoutSessionResponseDto }> {
    const session = await this.checkoutService.cancelCheckoutSession(
      storeSlug,
      user,
      sessionHeader,
      checkoutSessionId,
      extractRequestAuditMeta(req),
    );
    return ok(session);
  }
}
