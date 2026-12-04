import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { CartStatus, CheckoutSessionStatus, Prisma, ProductStatus } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { formatRequiredMoney } from '../catalog/catalog.utils';
import { ReservationsService } from '../inventory/reservations.service';
import {
  CART_ITEM_WITH_VARIANT_INCLUDE,
  CartWithItemsRecord,
  computeLiveAvailableStock,
  evaluateCartState,
  isProductTrackingRequired,
} from './cart.mapper';
import {
  StorefrontAddCartItemDto,
  StorefrontCartMergeResponseDto,
  StorefrontCartResponseDto,
  StorefrontUpdateCartItemDto,
} from './dto/storefront-cart.dto';
import {
  CartActorContext,
  DEFAULT_CART_TTL_MS,
  PrismaClientOrTx,
  StorefrontCustomerHelper,
} from './storefront-customer.helper';

const MAX_CART_LINE_QUANTITY = 1000;

@Injectable()
export class StorefrontCartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly customerHelper: StorefrontCustomerHelper,
    private readonly reservationsService: ReservationsService,
  ) {}

  async getOrCreateCart(
    storeSlug: string,
    user: AuthenticatedUser | undefined,
    rawSessionHeader: string | undefined,
    auditMeta: RequestAuditMeta,
  ): Promise<StorefrontCartResponseDto> {
    const store = await this.customerHelper.resolveActiveStoreBySlug(storeSlug);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + DEFAULT_CART_TTL_MS);

    if (user) {
      const result = await this.prisma.$transaction(async (tx) => {
        const customer = await this.customerHelper.ensureAuthenticatedCustomer(store.id, user, tx);
        await this.customerHelper.lockCustomerCartScope(tx, store.id, customer.id);
        const existing = await this.findLatestActiveCart(
          tx,
          store.id,
          { customerId: customer.id },
          now,
        );
        if (existing) {
          return existing;
        }

        const created = await tx.cart.create({
          data: {
            storeId: store.id,
            customerId: customer.id,
            currency: store.defaultCurrency,
            status: CartStatus.active,
            expiresAt,
          },
          include: CART_ITEM_WITH_VARIANT_INCLUDE,
        });

        await this.auditService.record(
          {
            storeId: store.id,
            actorId: user.id,
            action: 'cart.created',
            resourceType: 'cart',
            resourceId: created.id,
            afterData: {
              customerId: customer.id,
              currency: created.currency,
              mode: 'customer',
            },
            ipAddress: auditMeta.ipAddress,
            userAgent: auditMeta.userAgent,
          },
          tx,
        );

        return created;
      });

      return evaluateCartState(result).dto;
    }

    const incomingToken = this.customerHelper.extractGuestSessionToken(rawSessionHeader);
    const guestResult = await this.prisma.$transaction(async (tx) => {
      if (incomingToken) {
        const existingGuest = await this.findLatestActiveCart(
          tx,
          store.id,
          { sessionToken: incomingToken },
          now,
        );
        if (existingGuest) {
          return existingGuest;
        }
      }

      const sessionToken = this.customerHelper.generateGuestSessionToken();
      const created = await tx.cart.create({
        data: {
          storeId: store.id,
          sessionToken,
          currency: store.defaultCurrency,
          status: CartStatus.active,
          expiresAt,
        },
        include: CART_ITEM_WITH_VARIANT_INCLUDE,
      });

      await this.auditService.record(
        {
          storeId: store.id,
          actorId: null,
          action: 'cart.created',
          resourceType: 'cart',
          resourceId: created.id,
          afterData: {
            currency: created.currency,
            mode: 'guest',
          },
          ipAddress: auditMeta.ipAddress,
          userAgent: auditMeta.userAgent,
        },
        tx,
      );

      return created;
    });

    return evaluateCartState(guestResult, { exposeSessionToken: true }).dto;
  }

  async getCurrentCart(
    storeSlug: string,
    user: AuthenticatedUser | undefined,
    rawSessionHeader: string | undefined,
  ): Promise<StorefrontCartResponseDto> {
    const store = await this.customerHelper.resolveActiveStoreBySlug(storeSlug);
    const actor = await this.customerHelper.resolveActorContext(store.id, user, rawSessionHeader);
    const cart = await this.findRequiredActiveCart(this.prisma, store.id, actor, new Date());
    return evaluateCartState(cart).dto;
  }

  async addItem(
    storeSlug: string,
    user: AuthenticatedUser | undefined,
    rawSessionHeader: string | undefined,
    dto: StorefrontAddCartItemDto,
    auditMeta: RequestAuditMeta,
  ): Promise<StorefrontCartResponseDto> {
    const store = await this.customerHelper.resolveActiveStoreBySlug(storeSlug);
    const now = new Date();

    const updatedCart = await this.prisma.$transaction(async (tx) => {
      const actor = await this.customerHelper.resolveActorContext(
        store.id,
        user,
        rawSessionHeader,
        tx,
      );
      if (actor.customerId) {
        await this.customerHelper.lockCustomerCartScope(tx, store.id, actor.customerId);
      }

      let cart = await this.findLatestActiveCart(
        tx,
        store.id,
        actor.customerId ? { customerId: actor.customerId } : { sessionToken: actor.sessionToken! },
        now,
      );

      if (!cart) {
        if (!actor.customerId) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Active guest cart not found',
          });
        }
        cart = await tx.cart.create({
          data: {
            storeId: store.id,
            customerId: actor.customerId,
            currency: store.defaultCurrency,
            status: CartStatus.active,
            expiresAt: new Date(now.getTime() + DEFAULT_CART_TTL_MS),
          },
          include: CART_ITEM_WITH_VARIANT_INCLUDE,
        });
      }

      await this.customerHelper.lockCartsForUpdate(tx, store.id, [cart.id]);
      await this.assertNoActiveOpenCheckout(tx, store.id, cart.id, auditMeta, now);

      if (cart.currency !== store.defaultCurrency) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: `Cart currency ${cart.currency} does not match store currency ${store.defaultCurrency}`,
        });
      }

      const variant = await this.loadPurchasableVariant(tx, store.id, dto.variantId);
      if (variant.product.currency && variant.product.currency !== store.defaultCurrency) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: `Product currency ${variant.product.currency} does not match store currency ${store.defaultCurrency}`,
        });
      }

      const existingItem = await tx.cartItem.findUnique({
        where: {
          cartId_variantId: {
            cartId: cart.id,
            variantId: variant.id,
          },
        },
      });

      const nextQuantity = (existingItem?.quantity ?? 0) + dto.quantity;
      if (nextQuantity > MAX_CART_LINE_QUANTITY) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Request validation failed',
          details: [
            {
              field: 'quantity',
              issue: `Total quantity for a cart line cannot exceed ${MAX_CART_LINE_QUANTITY}`,
            },
          ],
        });
      }

      this.assertVariantStockSatisfied(variant, nextQuantity);

      let savedItemId: string;
      if (existingItem) {
        const updated = await tx.cartItem.update({
          where: { id: existingItem.id },
          data: {
            quantity: nextQuantity,
            unitPriceSnapshot: variant.price,
          },
        });
        savedItemId = updated.id;
      } else {
        const created = await tx.cartItem.create({
          data: {
            storeId: store.id,
            cartId: cart.id,
            variantId: variant.id,
            quantity: nextQuantity,
            unitPriceSnapshot: variant.price,
          },
        });
        savedItemId = created.id;
      }

      await this.auditService.record(
        {
          storeId: store.id,
          actorId: actor.userId,
          action: 'cart.item_added',
          resourceType: 'cart',
          resourceId: cart.id,
          beforeData: existingItem
            ? { quantity: existingItem.quantity, itemId: existingItem.id }
            : null,
          afterData: {
            itemId: savedItemId,
            variantId: variant.id,
            quantity: nextQuantity,
            unitPriceSnapshot: formatRequiredMoney(variant.price),
          },
          ipAddress: auditMeta.ipAddress,
          userAgent: auditMeta.userAgent,
        },
        tx,
      );

      return tx.cart.findUniqueOrThrow({
        where: { id: cart.id },
        include: CART_ITEM_WITH_VARIANT_INCLUDE,
      });
    });

    return evaluateCartState(updatedCart).dto;
  }

  async updateItemQuantity(
    storeSlug: string,
    user: AuthenticatedUser | undefined,
    rawSessionHeader: string | undefined,
    itemId: string,
    dto: StorefrontUpdateCartItemDto,
    auditMeta: RequestAuditMeta,
  ): Promise<StorefrontCartResponseDto> {
    const store = await this.customerHelper.resolveActiveStoreBySlug(storeSlug);
    const now = new Date();

    const updatedCart = await this.prisma.$transaction(async (tx) => {
      const actor = await this.customerHelper.resolveActorContext(
        store.id,
        user,
        rawSessionHeader,
        tx,
      );
      const cart = await this.findRequiredActiveCart(tx, store.id, actor, now);
      await this.customerHelper.lockCartsForUpdate(tx, store.id, [cart.id]);
      await this.assertNoActiveOpenCheckout(tx, store.id, cart.id, auditMeta, now);

      const item = await tx.cartItem.findFirst({
        where: {
          id: itemId,
          cartId: cart.id,
          storeId: store.id,
        },
      });

      if (!item) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Cart item not found',
        });
      }

      const variant = await this.loadPurchasableVariant(tx, store.id, item.variantId);
      this.assertVariantStockSatisfied(variant, dto.quantity);

      await tx.cartItem.update({
        where: { id: item.id },
        data: {
          quantity: dto.quantity,
          unitPriceSnapshot: variant.price,
        },
      });

      await this.auditService.record(
        {
          storeId: store.id,
          actorId: actor.userId,
          action: 'cart.item_updated',
          resourceType: 'cart',
          resourceId: cart.id,
          beforeData: { itemId: item.id, variantId: item.variantId, quantity: item.quantity },
          afterData: {
            itemId: item.id,
            variantId: item.variantId,
            quantity: dto.quantity,
            unitPriceSnapshot: formatRequiredMoney(variant.price),
          },
          ipAddress: auditMeta.ipAddress,
          userAgent: auditMeta.userAgent,
        },
        tx,
      );

      return tx.cart.findUniqueOrThrow({
        where: { id: cart.id },
        include: CART_ITEM_WITH_VARIANT_INCLUDE,
      });
    });

    return evaluateCartState(updatedCart).dto;
  }

  async removeItem(
    storeSlug: string,
    user: AuthenticatedUser | undefined,
    rawSessionHeader: string | undefined,
    itemId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<StorefrontCartResponseDto> {
    const store = await this.customerHelper.resolveActiveStoreBySlug(storeSlug);
    const now = new Date();

    const updatedCart = await this.prisma.$transaction(async (tx) => {
      const actor = await this.customerHelper.resolveActorContext(
        store.id,
        user,
        rawSessionHeader,
        tx,
      );
      const cart = await this.findRequiredActiveCart(tx, store.id, actor, now);
      await this.customerHelper.lockCartsForUpdate(tx, store.id, [cart.id]);
      await this.assertNoActiveOpenCheckout(tx, store.id, cart.id, auditMeta, now);

      const item = await tx.cartItem.findFirst({
        where: {
          id: itemId,
          cartId: cart.id,
          storeId: store.id,
        },
      });

      if (!item) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Cart item not found',
        });
      }

      await tx.cartItem.delete({
        where: { id: item.id },
      });

      await this.auditService.record(
        {
          storeId: store.id,
          actorId: actor.userId,
          action: 'cart.item_removed',
          resourceType: 'cart',
          resourceId: cart.id,
          beforeData: {
            itemId: item.id,
            variantId: item.variantId,
            quantity: item.quantity,
          },
          ipAddress: auditMeta.ipAddress,
          userAgent: auditMeta.userAgent,
        },
        tx,
      );

      return tx.cart.findUniqueOrThrow({
        where: { id: cart.id },
        include: CART_ITEM_WITH_VARIANT_INCLUDE,
      });
    });

    return evaluateCartState(updatedCart).dto;
  }

  async clearCart(
    storeSlug: string,
    user: AuthenticatedUser | undefined,
    rawSessionHeader: string | undefined,
    auditMeta: RequestAuditMeta,
  ): Promise<StorefrontCartResponseDto> {
    const store = await this.customerHelper.resolveActiveStoreBySlug(storeSlug);
    const now = new Date();

    const updatedCart = await this.prisma.$transaction(async (tx) => {
      const actor = await this.customerHelper.resolveActorContext(
        store.id,
        user,
        rawSessionHeader,
        tx,
      );
      const cart = await this.findRequiredActiveCart(tx, store.id, actor, now);
      await this.customerHelper.lockCartsForUpdate(tx, store.id, [cart.id]);
      await this.assertNoActiveOpenCheckout(tx, store.id, cart.id, auditMeta, now);

      const deleted = await tx.cartItem.deleteMany({
        where: {
          cartId: cart.id,
          storeId: store.id,
        },
      });

      await this.auditService.record(
        {
          storeId: store.id,
          actorId: actor.userId,
          action: 'cart.cleared',
          resourceType: 'cart',
          resourceId: cart.id,
          beforeData: { removedCount: deleted.count },
          afterData: { removedCount: deleted.count },
          ipAddress: auditMeta.ipAddress,
          userAgent: auditMeta.userAgent,
        },
        tx,
      );

      return tx.cart.findUniqueOrThrow({
        where: { id: cart.id },
        include: CART_ITEM_WITH_VARIANT_INCLUDE,
      });
    });

    return evaluateCartState(updatedCart).dto;
  }

  async mergeGuestCart(
    storeSlug: string,
    user: AuthenticatedUser | undefined,
    rawSessionHeader: string | undefined,
    auditMeta: RequestAuditMeta,
  ): Promise<StorefrontCartMergeResponseDto> {
    if (!user) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Authentication is required to merge a guest cart',
      });
    }

    const sessionToken = this.customerHelper.extractGuestSessionToken(rawSessionHeader);
    if (!sessionToken) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [
          {
            field: 'x-cart-session',
            issue: 'X-Cart-Session header is required when merging a guest cart',
          },
        ],
      });
    }

    const store = await this.customerHelper.resolveActiveStoreBySlug(storeSlug);
    const now = new Date();

    const mergeResult = await this.prisma.$transaction(async (tx) => {
      const customer = await this.customerHelper.ensureAuthenticatedCustomer(store.id, user, tx);
      await this.customerHelper.lockCustomerCartScope(tx, store.id, customer.id);
      const guestCart = await tx.cart.findFirst({
        where: {
          storeId: store.id,
          sessionToken,
          status: CartStatus.active,
        },
        include: CART_ITEM_WITH_VARIANT_INCLUDE,
      });

      if (!guestCart || (guestCart.expiresAt && guestCart.expiresAt <= now)) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Active guest cart not found',
        });
      }

      if (guestCart.customerId && guestCart.customerId !== customer.id) {
        throw new ForbiddenException({
          code: ERROR_CODES.FORBIDDEN,
          message: 'Guest cart belongs to another customer',
        });
      }

      const targetCart = await this.findLatestActiveCart(
        tx,
        store.id,
        { customerId: customer.id },
        now,
      );

      await this.customerHelper.lockCartsForUpdate(
        tx,
        store.id,
        targetCart ? [guestCart.id, targetCart.id] : [guestCart.id],
      );

      await this.assertNoActiveOpenCheckout(tx, store.id, guestCart.id, auditMeta, now);

      // Claim guest cart directly if customer has no existing active cart yet.
      if (!targetCart) {
        const claimed = await tx.cart.update({
          where: { id: guestCart.id },
          data: {
            customerId: customer.id,
            sessionToken: null,
            expiresAt: new Date(now.getTime() + DEFAULT_CART_TTL_MS),
          },
          include: CART_ITEM_WITH_VARIANT_INCLUDE,
        });

        await this.auditService.record(
          {
            storeId: store.id,
            actorId: user.id,
            action: 'cart.merged',
            resourceType: 'cart',
            resourceId: claimed.id,
            beforeData: { guestCartId: guestCart.id, claimedDirectly: true },
            afterData: { targetCartId: claimed.id, mergedItemCount: claimed.items.length },
            ipAddress: auditMeta.ipAddress,
            userAgent: auditMeta.userAgent,
          },
          tx,
        );

        return {
          cart: claimed,
          mergedItemCount: claimed.items.length,
          skippedInactiveCount: 0,
        };
      }

      if (targetCart.id === guestCart.id) {
        const cleaned = guestCart.sessionToken
          ? await tx.cart.update({
              where: { id: guestCart.id },
              data: { sessionToken: null },
              include: CART_ITEM_WITH_VARIANT_INCLUDE,
            })
          : targetCart;
        return {
          cart: cleaned,
          mergedItemCount: 0,
          skippedInactiveCount: 0,
        };
      }

      await this.assertNoActiveOpenCheckout(tx, store.id, targetCart.id, auditMeta, now);

      const targetByVariant = new Map(targetCart.items.map((item) => [item.variantId, item]));
      let mergedItemCount = 0;
      let skippedInactiveCount = 0;

      for (const guestItem of guestCart.items) {
        const variant = guestItem.variant;
        const isPurchasable =
          variant.isActive &&
          variant.product.deletedAt === null &&
          variant.product.status === ProductStatus.active &&
          (!variant.product.currency || variant.product.currency === store.defaultCurrency) &&
          (Boolean(variant.inventoryItem) || !isProductTrackingRequired(variant.product.metadata));

        if (!isPurchasable) {
          skippedInactiveCount += 1;
          continue;
        }

        const existing = targetByVariant.get(guestItem.variantId);
        let desiredQty = Math.min(
          MAX_CART_LINE_QUANTITY,
          (existing?.quantity ?? 0) + guestItem.quantity,
        );

        if (variant.inventoryItem?.trackInventory) {
          const liveAvailable = computeLiveAvailableStock(variant.inventoryItem);
          if (liveAvailable <= 0) {
            skippedInactiveCount += 1;
            continue;
          }
          desiredQty = Math.min(desiredQty, Math.max(existing?.quantity ?? 0, liveAvailable));
        }

        if (existing) {
          await tx.cartItem.update({
            where: { id: existing.id },
            data: {
              quantity: desiredQty,
              unitPriceSnapshot:
                existing.unitPriceSnapshot ?? guestItem.unitPriceSnapshot ?? variant.price,
            },
          });
        } else {
          await tx.cartItem.create({
            data: {
              storeId: store.id,
              cartId: targetCart.id,
              variantId: guestItem.variantId,
              quantity: desiredQty,
              unitPriceSnapshot: guestItem.unitPriceSnapshot ?? variant.price,
            },
          });
        }
        mergedItemCount += 1;
      }

      await tx.cartItem.deleteMany({
        where: { cartId: guestCart.id },
      });

      await tx.cart.update({
        where: { id: guestCart.id },
        data: {
          status: CartStatus.abandoned,
          sessionToken: null,
        },
      });

      const reloaded = await tx.cart.findUniqueOrThrow({
        where: { id: targetCart.id },
        include: CART_ITEM_WITH_VARIANT_INCLUDE,
      });

      await this.auditService.record(
        {
          storeId: store.id,
          actorId: user.id,
          action: 'cart.merged',
          resourceType: 'cart',
          resourceId: reloaded.id,
          beforeData: {
            guestCartId: guestCart.id,
            guestItemCount: guestCart.items.length,
          },
          afterData: {
            targetCartId: reloaded.id,
            mergedItemCount,
            skippedInactiveCount,
          },
          ipAddress: auditMeta.ipAddress,
          userAgent: auditMeta.userAgent,
        },
        tx,
      );

      return {
        cart: reloaded,
        mergedItemCount,
        skippedInactiveCount,
      };
    });

    return {
      cart: evaluateCartState(mergeResult.cart).dto,
      mergedItemCount: mergeResult.mergedItemCount,
      skippedInactiveCount: mergeResult.skippedInactiveCount,
    };
  }

  /**
   * Ensures an active non-expired cart matching the resolved actor context exists,
   * automatically expiring stale overdue checkouts if present before throwing on active checkouts.
   */
  async assertNoActiveOpenCheckout(
    tx: Prisma.TransactionClient,
    storeId: string,
    cartId: string,
    auditMeta: RequestAuditMeta,
    now: Date,
  ): Promise<void> {
    const openCheckouts = await tx.checkoutSession.findMany({
      where: {
        storeId,
        cartId,
        status: CheckoutSessionStatus.open,
      },
      select: {
        id: true,
        expiresAt: true,
      },
    });

    for (const checkout of openCheckouts) {
      if (checkout.expiresAt <= now) {
        await tx.checkoutSession.updateMany({
          where: {
            id: checkout.id,
            status: CheckoutSessionStatus.open,
          },
          data: {
            status: CheckoutSessionStatus.expired,
          },
        });
        await this.reservationsService.expireReservationByCheckoutSession(
          null,
          storeId,
          checkout.id,
          auditMeta,
          tx,
        );
      } else {
        throw new ConflictException({
          code: ERROR_CODES.INVALID_CHECKOUT_STATE,
          message: 'Active checkout session must be cancelled before modifying the cart',
        });
      }
    }
  }

  private async findLatestActiveCart(
    db: PrismaClientOrTx,
    storeId: string,
    scope: { customerId: string } | { sessionToken: string },
    now: Date,
  ): Promise<CartWithItemsRecord | null> {
    const cart = await db.cart.findFirst({
      where: {
        storeId,
        ...scope,
        status: CartStatus.active,
      },
      orderBy: { createdAt: 'desc' },
      include: CART_ITEM_WITH_VARIANT_INCLUDE,
    });

    if (!cart) {
      return null;
    }

    if (cart.expiresAt && cart.expiresAt <= now) {
      await db.cart.update({
        where: { id: cart.id },
        data: {
          status: CartStatus.abandoned,
          sessionToken: null,
        },
      });
      return null;
    }

    return cart;
  }

  private async findRequiredActiveCart(
    db: PrismaClientOrTx,
    storeId: string,
    actor: CartActorContext,
    now: Date,
  ): Promise<CartWithItemsRecord> {
    const cart = await this.findLatestActiveCart(
      db,
      storeId,
      actor.customerId ? { customerId: actor.customerId } : { sessionToken: actor.sessionToken! },
      now,
    );

    if (!cart) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Active cart not found',
      });
    }

    return cart;
  }

  private async loadPurchasableVariant(db: PrismaClientOrTx, storeId: string, variantId: string) {
    const variant = await db.productVariant.findFirst({
      where: {
        id: variantId,
        storeId,
      },
      include: {
        product: {
          select: {
            id: true,
            title: true,
            status: true,
            currency: true,
            deletedAt: true,
            metadata: true,
          },
        },
        inventoryItem: {
          select: {
            id: true,
            onHand: true,
            reserved: true,
            available: true,
            trackInventory: true,
          },
        },
      },
    });

    if (
      !variant ||
      !variant.isActive ||
      variant.product.deletedAt !== null ||
      variant.product.status !== ProductStatus.active
    ) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Product variant not found or unavailable',
      });
    }

    return variant;
  }

  private assertVariantStockSatisfied(
    variant: {
      id: string;
      sku: string;
      product: { metadata: Prisma.JsonValue };
      inventoryItem: { onHand: number; reserved: number; trackInventory: boolean } | null;
    },
    requestedQuantity: number,
  ): void {
    if (!variant.inventoryItem) {
      if (isProductTrackingRequired(variant.product.metadata)) {
        throw new ConflictException({
          code: ERROR_CODES.INVENTORY_NOT_INITIALIZED,
          message: `Inventory has not been initialized for tracked variant ${variant.sku}`,
        });
      }
      return;
    }

    if (!variant.inventoryItem.trackInventory) {
      return;
    }

    const available = computeLiveAvailableStock(variant.inventoryItem);
    if (available < requestedQuantity) {
      throw new ConflictException({
        code: ERROR_CODES.INSUFFICIENT_STOCK,
        message: `Insufficient stock for variant ${variant.sku}: requested ${requestedQuantity}, available ${available}`,
      });
    }
  }
}
