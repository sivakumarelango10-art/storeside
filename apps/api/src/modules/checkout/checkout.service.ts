import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CartStatus,
  CheckoutSessionStatus,
  Prisma,
  ProductStatus,
  StockReservationStatus,
} from '@prisma/client';
import { createHash } from 'crypto';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  CART_ITEM_WITH_VARIANT_INCLUDE,
  CartWithItemsRecord,
  evaluateCartState,
  isProductTrackingRequired,
} from '../cart/cart.mapper';
import { StorefrontCustomerHelper } from '../cart/storefront-customer.helper';
import { formatRequiredMoney, isUniqueViolation } from '../catalog/catalog.utils';
import { CreateReservationItemDto } from '../inventory/dto/create-reservation-group.dto';
import { ReservationsService } from '../inventory/reservations.service';
import {
  CheckoutAddressDto,
  CheckoutSessionResponseDto,
  CreateCheckoutSessionDto,
} from './dto/checkout.dto';
import {
  calculateCheckoutTotals,
  evaluateCouponDiscount,
  parseStoreCheckoutPricingConfig,
} from './pricing.calculator';

const DEFAULT_CHECKOUT_TTL_SECONDS = 900;

const CHECKOUT_SESSION_INCLUDE = {
  coupon: {
    select: {
      id: true,
      code: true,
    },
  },
  stockReservationGroups: {
    orderBy: { createdAt: 'desc' as const },
    take: 1,
    include: {
      items: {
        select: { id: true },
      },
    },
  },
} satisfies Prisma.CheckoutSessionInclude;

type CheckoutSessionWithRelations = Prisma.CheckoutSessionGetPayload<{
  include: typeof CHECKOUT_SESSION_INCLUDE;
}>;

export interface LockedCheckoutForOrder {
  checkoutSession: CheckoutSessionWithRelations;
  cart: CartWithItemsRecord;
  activeReservationGroupIds: string[];
}

@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly customerHelper: StorefrontCustomerHelper,
    private readonly reservationsService: ReservationsService,
  ) {}

  async createCheckoutSession(
    storeSlug: string,
    user: AuthenticatedUser | undefined,
    rawSessionHeader: string | undefined,
    headerIdempotencyKey: string | undefined,
    dto: CreateCheckoutSessionDto,
    auditMeta: RequestAuditMeta,
  ): Promise<CheckoutSessionResponseDto> {
    const store = await this.customerHelper.resolveActiveStoreBySlug(storeSlug);
    const idempotencyKey = this.resolveIdempotencyKey(headerIdempotencyKey, dto.idempotencyKey);

    if (dto.shippingAddressId && dto.shippingAddress) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [
          {
            field: 'shippingAddressId',
            issue: 'Provide either shippingAddressId or shippingAddress, not both',
          },
        ],
      });
    }

    if (!dto.shippingAddressId && !dto.shippingAddress) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [
          {
            field: 'shippingAddress',
            issue: 'A shippingAddressId or shippingAddress payload is required',
          },
        ],
      });
    }

    if (dto.shippingAddressId && !user) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [
          {
            field: 'shippingAddressId',
            issue: 'Saved customer shipping addresses require authentication',
          },
        ],
      });
    }

    const now = new Date();
    const ttlSeconds = dto.ttlSeconds ?? DEFAULT_CHECKOUT_TTL_SECONDS;
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

    try {
      const createdOrReplayed = await this.prisma.$transaction(async (tx) => {
        const actor = await this.customerHelper.resolveActorContext(
          store.id,
          user,
          rawSessionHeader,
          tx,
        );

        const resolvedCustomerEmail = dto.customerEmail ?? actor.customerEmail ?? null;
        if (!resolvedCustomerEmail) {
          throw new BadRequestException({
            code: ERROR_CODES.VALIDATION_ERROR,
            message: 'Request validation failed',
            details: [
              {
                field: 'customerEmail',
                issue: 'customerEmail is required for guest checkout',
              },
            ],
          });
        }

        await this.acquireCheckoutIdempotencyLock(tx, store.id, idempotencyKey);

        const cart = await tx.cart.findFirst({
          where: {
            storeId: store.id,
            ...(actor.customerId
              ? { customerId: actor.customerId }
              : { sessionToken: actor.sessionToken! }),
            status: CartStatus.active,
          },
          orderBy: { createdAt: 'desc' },
          include: CART_ITEM_WITH_VARIANT_INCLUDE,
        });

        const existingByKey = await tx.checkoutSession.findFirst({
          where: {
            storeId: store.id,
            idempotencyKey,
          },
          include: {
            ...CHECKOUT_SESSION_INCLUDE,
            cart: {
              select: {
                id: true,
                customerId: true,
                sessionToken: true,
                items: {
                  select: {
                    variantId: true,
                    quantity: true,
                  },
                },
              },
            },
          },
        });

        if (existingByKey) {
          const isOwned = actor.customerId
            ? existingByKey.customerId === actor.customerId ||
              existingByKey.cart.customerId === actor.customerId
            : existingByKey.customerId === null &&
              existingByKey.cart.sessionToken === actor.sessionToken;

          if (!isOwned) {
            throw new ConflictException({
              code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
              message: 'Idempotency-Key is already associated with another checkout session',
            });
          }

          const resolvedShipping = await this.resolveShippingAddress(
            tx,
            store.id,
            actor.customerId,
            dto.shippingAddressId,
            dto.shippingAddress,
          );
          const resolvedBilling = dto.billingAddress
            ? this.normalizeAddressSnapshot(dto.billingAddress)
            : resolvedShipping.snapshot;

          const replayFingerprint = this.buildRequestFingerprint({
            storeId: store.id,
            cartId: existingByKey.cartId,
            customerId: actor.customerId,
            customerEmail: resolvedCustomerEmail,
            shippingAddressId: resolvedShipping.addressId,
            shippingAddress: resolvedShipping.snapshot,
            billingAddress: resolvedBilling,
            couponCode: dto.couponCode ?? null,
            notes: dto.notes ?? null,
            currency: store.defaultCurrency,
            items: existingByKey.cart.items.map((i) => ({
              variantId: i.variantId,
              quantity: i.quantity,
            })),
          });

          if (existingByKey.requestFingerprint !== replayFingerprint) {
            throw new ConflictException({
              code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
              message: 'Idempotency-Key cannot be reused with a different checkout payload',
            });
          }

          return existingByKey;
        }

        const resolvedShipping = await this.resolveShippingAddress(
          tx,
          store.id,
          actor.customerId,
          dto.shippingAddressId,
          dto.shippingAddress,
        );
        const resolvedBilling = dto.billingAddress
          ? this.normalizeAddressSnapshot(dto.billingAddress)
          : resolvedShipping.snapshot;

        if (!cart || (cart.expiresAt && cart.expiresAt <= now)) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Active cart not found',
          });
        }

        await this.customerHelper.lockCartsForUpdate(tx, store.id, [cart.id]);

        if (cart.currency !== store.defaultCurrency) {
          throw new ConflictException({
            code: ERROR_CODES.CONFLICT,
            message: `Cart currency ${cart.currency} does not match store currency ${store.defaultCurrency}`,
          });
        }

        if (cart.items.length === 0) {
          throw new BadRequestException({
            code: ERROR_CODES.CART_EMPTY,
            message: 'Cannot start checkout with an empty cart',
          });
        }

        const existingOpenCheckouts = await tx.checkoutSession.findMany({
          where: {
            storeId: store.id,
            cartId: cart.id,
            status: CheckoutSessionStatus.open,
          },
          select: { id: true, expiresAt: true },
        });

        for (const existingOpen of existingOpenCheckouts) {
          if (existingOpen.expiresAt <= now) {
            await tx.checkoutSession.updateMany({
              where: {
                id: existingOpen.id,
                status: CheckoutSessionStatus.open,
              },
              data: {
                status: CheckoutSessionStatus.expired,
              },
            });
            await this.reservationsService.expireReservationByCheckoutSession(
              null,
              store.id,
              existingOpen.id,
              auditMeta,
              tx,
            );
          } else {
            throw new ConflictException({
              code: ERROR_CODES.INVALID_CHECKOUT_STATE,
              message: 'An open checkout session already exists for this cart',
            });
          }
        }

        const evaluatedCart = evaluateCartState(cart);

        if (evaluatedCart.priceChanges.length > 0 && dto.acknowledgePriceChanges !== true) {
          throw new ConflictException({
            code: ERROR_CODES.PRICE_CHANGED,
            message: 'One or more cart items have changed in price since they were added',
            details: evaluatedCart.priceChanges.map((change) => ({
              field: `items.${change.variantId}`,
              issue: `Unit price changed from ${change.previousPrice} to ${change.currentPrice}`,
              variantId: change.variantId,
              sku: change.sku,
              productTitle: change.productTitle,
              variantTitle: change.variantTitle,
              previousPrice: change.previousPrice,
              currentPrice: change.currentPrice,
            })),
          });
        }

        for (const item of cart.items) {
          const variant = item.variant;
          const product = variant.product;
          if (
            !variant.isActive ||
            product.deletedAt !== null ||
            product.status !== ProductStatus.active
          ) {
            throw new ConflictException({
              code: ERROR_CODES.CONFLICT,
              message: `Variant ${variant.sku} is no longer available for purchase`,
            });
          }

          if (product.currency && product.currency !== store.defaultCurrency) {
            throw new ConflictException({
              code: ERROR_CODES.CONFLICT,
              message: `Variant ${variant.sku} currency ${product.currency} does not match store currency ${store.defaultCurrency}`,
            });
          }

          if (!variant.inventoryItem && isProductTrackingRequired(product.metadata)) {
            throw new ConflictException({
              code: ERROR_CODES.INVENTORY_NOT_INITIALIZED,
              message: `Inventory has not been initialized for tracked variant ${variant.sku}`,
            });
          }
        }

        let couponId: string | null = null;
        let couponCodeApplied: string | null = null;
        let discountDecimal = new Prisma.Decimal(0);

        if (dto.couponCode) {
          const coupon = await tx.coupon.findUnique({
            where: {
              storeId_code: {
                storeId: store.id,
                code: dto.couponCode,
              },
            },
          });

          if (!coupon) {
            throw new BadRequestException({
              code: ERROR_CODES.INVALID_COUPON,
              message: `Coupon ${dto.couponCode} is invalid`,
            });
          }

          const evaluation = evaluateCouponDiscount(coupon, evaluatedCart.subtotalDecimal, now);
          if (!evaluation.valid) {
            throw new BadRequestException({
              code: evaluation.errorCode ?? ERROR_CODES.INVALID_COUPON,
              message: evaluation.errorMessage ?? 'Coupon is not eligible for this cart',
            });
          }

          couponId = coupon.id;
          couponCodeApplied = coupon.code;
          discountDecimal = evaluation.discountTotal;
        }

        const pricingConfig = parseStoreCheckoutPricingConfig(store.settings);
        const totals = calculateCheckoutTotals(
          evaluatedCart.subtotalDecimal,
          discountDecimal,
          pricingConfig,
        );

        const requestFingerprint = this.buildRequestFingerprint({
          storeId: store.id,
          cartId: cart.id,
          customerId: actor.customerId,
          customerEmail: resolvedCustomerEmail,
          shippingAddressId: resolvedShipping.addressId,
          shippingAddress: resolvedShipping.snapshot,
          billingAddress: resolvedBilling,
          couponCode: dto.couponCode ?? null,
          notes: dto.notes ?? null,
          currency: store.defaultCurrency,
          items: cart.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
        });

        const checkoutSession = await tx.checkoutSession.create({
          data: {
            storeId: store.id,
            cartId: cart.id,
            customerId: actor.customerId,
            userId: actor.userId,
            couponId,
            shippingAddressId: resolvedShipping.addressId,
            subtotal: totals.subtotal,
            discountTotal: totals.discountTotal,
            taxTotal: totals.taxTotal,
            shippingTotal: totals.shippingTotal,
            grandTotal: totals.grandTotal,
            currency: store.defaultCurrency,
            status: CheckoutSessionStatus.open,
            idempotencyKey,
            requestFingerprint,
            customerEmail: resolvedCustomerEmail,
            shippingAddress: resolvedShipping.snapshot as Prisma.InputJsonValue,
            shippingAddressSnapshot: resolvedShipping.snapshot as Prisma.InputJsonValue,
            billingAddress: resolvedBilling as Prisma.InputJsonValue,
            notes: dto.notes ?? null,
            expiresAt,
          },
        });

        // Reserve only inventory-tracked variants through Module 5's atomic reservation service.
        const reservationItems: CreateReservationItemDto[] = cart.items
          .filter((item) => Boolean(item.variant.inventoryItem?.trackInventory))
          .map((item) => ({
            inventoryItemId: item.variant.inventoryItem!.id,
            quantity: item.quantity,
          }));

        if (reservationItems.length > 0) {
          await this.reservationsService.createReservationGroup(
            actor.userId,
            store.id,
            {
              idempotencyKey: `checkout:${checkoutSession.id}`,
              checkoutSessionId: checkoutSession.id,
              referenceType: 'checkout_session',
              referenceId: checkoutSession.id,
              expiresAt: expiresAt.toISOString(),
              items: reservationItems,
            },
            undefined,
            auditMeta,
            tx,
          );
        }

        await this.auditService.record(
          {
            storeId: store.id,
            actorId: actor.userId,
            action: 'checkout.created',
            resourceType: 'checkout_session',
            resourceId: checkoutSession.id,
            afterData: {
              cartId: cart.id,
              customerId: actor.customerId,
              couponCode: couponCodeApplied,
              subtotal: totals.subtotal.toFixed(2),
              discountTotal: totals.discountTotal.toFixed(2),
              taxTotal: totals.taxTotal.toFixed(2),
              shippingTotal: totals.shippingTotal.toFixed(2),
              grandTotal: totals.grandTotal.toFixed(2),
              trackedReservationItems: reservationItems.length,
              priceChangesAcknowledged: evaluatedCart.priceChanges.length > 0,
            },
            ipAddress: auditMeta.ipAddress,
            userAgent: auditMeta.userAgent,
          },
          tx,
        );

        return tx.checkoutSession.findUniqueOrThrow({
          where: { id: checkoutSession.id },
          include: CHECKOUT_SESSION_INCLUDE,
        });
      });

      return this.mapCheckoutSession(createdOrReplayed);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({
          code: ERROR_CODES.INVALID_CHECKOUT_STATE,
          message: 'An open checkout session or duplicate idempotency key already exists',
        });
      }
      throw err;
    }
  }

  async getCheckoutSession(
    storeSlug: string,
    user: AuthenticatedUser | undefined,
    rawSessionHeader: string | undefined,
    checkoutSessionId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<CheckoutSessionResponseDto> {
    const store = await this.customerHelper.resolveActiveStoreBySlug(storeSlug);
    const actor = await this.customerHelper.resolveActorContext(store.id, user, rawSessionHeader);
    const now = new Date();

    const session = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.checkoutSession.findFirst({
        where: {
          id: checkoutSessionId,
          storeId: store.id,
        },
        include: {
          ...CHECKOUT_SESSION_INCLUDE,
          cart: {
            select: {
              id: true,
              customerId: true,
              sessionToken: true,
            },
          },
        },
      });

      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Checkout session not found',
        });
      }

      this.assertCheckoutOwnership(existing, existing.cart, actor);

      if (existing.status === CheckoutSessionStatus.open && existing.expiresAt <= now) {
        await tx.$queryRaw`
          SELECT id
          FROM public.checkout_sessions
          WHERE id = ${existing.id}::uuid
            AND store_id = ${store.id}::uuid
          FOR UPDATE
        `;

        const lockedCurrent = await tx.checkoutSession.findFirst({
          where: { id: existing.id, storeId: store.id },
          select: { status: true, expiresAt: true },
        });

        if (
          lockedCurrent &&
          lockedCurrent.status === CheckoutSessionStatus.open &&
          lockedCurrent.expiresAt <= now
        ) {
          await tx.checkoutSession.updateMany({
            where: {
              id: existing.id,
              status: CheckoutSessionStatus.open,
            },
            data: {
              status: CheckoutSessionStatus.expired,
            },
          });
          await this.reservationsService.expireReservationByCheckoutSession(
            null,
            store.id,
            existing.id,
            auditMeta,
            tx,
          );
        }

        return tx.checkoutSession.findUniqueOrThrow({
          where: { id: existing.id },
          include: CHECKOUT_SESSION_INCLUDE,
        });
      }

      return existing;
    });

    return this.mapCheckoutSession(session);
  }

  async cancelCheckoutSession(
    storeSlug: string,
    user: AuthenticatedUser | undefined,
    rawSessionHeader: string | undefined,
    checkoutSessionId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<CheckoutSessionResponseDto> {
    const store = await this.customerHelper.resolveActiveStoreBySlug(storeSlug);
    const actor = await this.customerHelper.resolveActorContext(store.id, user, rawSessionHeader);
    const now = new Date();

    const outcome = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id
        FROM public.checkout_sessions
        WHERE id = ${checkoutSessionId}::uuid
          AND store_id = ${store.id}::uuid
        FOR UPDATE
      `;

      const existing = await tx.checkoutSession.findFirst({
        where: {
          id: checkoutSessionId,
          storeId: store.id,
        },
        include: {
          ...CHECKOUT_SESSION_INCLUDE,
          cart: {
            select: {
              id: true,
              customerId: true,
              sessionToken: true,
            },
          },
        },
      });

      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Checkout session not found',
        });
      }

      this.assertCheckoutOwnership(existing, existing.cart, actor);

      if (existing.status === CheckoutSessionStatus.cancelled) {
        return { expiredOnRead: false as const, session: existing };
      }

      if (existing.status === CheckoutSessionStatus.completed) {
        throw new ConflictException({
          code: ERROR_CODES.INVALID_CHECKOUT_STATE,
          message: 'Completed checkout session cannot be cancelled',
        });
      }

      if (
        existing.status === CheckoutSessionStatus.expired ||
        (existing.status === CheckoutSessionStatus.open && existing.expiresAt <= now)
      ) {
        if (existing.status === CheckoutSessionStatus.open) {
          await tx.checkoutSession.updateMany({
            where: {
              id: existing.id,
              status: CheckoutSessionStatus.open,
            },
            data: {
              status: CheckoutSessionStatus.expired,
            },
          });
        }
        await this.reservationsService.expireReservationByCheckoutSession(
          null,
          store.id,
          existing.id,
          auditMeta,
          tx,
        );
        return { expiredOnRead: true as const, session: existing };
      }

      await this.reservationsService.releaseReservationByCheckoutSession(
        actor.userId,
        store.id,
        existing.id,
        auditMeta,
        tx,
      );

      await tx.checkoutSession.update({
        where: { id: existing.id },
        data: {
          status: CheckoutSessionStatus.cancelled,
        },
      });

      await this.auditService.record(
        {
          storeId: store.id,
          actorId: actor.userId,
          action: 'checkout.cancelled',
          resourceType: 'checkout_session',
          resourceId: existing.id,
          beforeData: { status: existing.status },
          afterData: { status: CheckoutSessionStatus.cancelled },
          ipAddress: auditMeta.ipAddress,
          userAgent: auditMeta.userAgent,
        },
        tx,
      );

      const updated = await tx.checkoutSession.findUniqueOrThrow({
        where: { id: existing.id },
        include: CHECKOUT_SESSION_INCLUDE,
      });

      return { expiredOnRead: false as const, session: updated };
    });

    if (outcome.expiredOnRead) {
      throw new ConflictException({
        code: ERROR_CODES.CHECKOUT_EXPIRED,
        message: 'Checkout session has expired and can no longer be cancelled',
      });
    }

    return this.mapCheckoutSession(outcome.session);
  }

  /**
   * Module 7 handoff contract: acquires a row lock on an open, non-expired checkout session
   * inside the caller's transaction before creating Order + OrderItems + CouponRedemption
   * and confirming active StockReservationGroup(s).
   */
  async lockOpenCheckoutForOrder(
    tx: Prisma.TransactionClient,
    storeId: string,
    checkoutSessionId: string,
  ): Promise<LockedCheckoutForOrder> {
    const now = new Date();
    await tx.$queryRaw`
      SELECT id
      FROM public.checkout_sessions
      WHERE id = ${checkoutSessionId}::uuid
        AND store_id = ${storeId}::uuid
      FOR UPDATE
    `;

    const checkoutSession = await tx.checkoutSession.findFirst({
      where: {
        id: checkoutSessionId,
        storeId,
      },
      include: {
        ...CHECKOUT_SESSION_INCLUDE,
        stockReservationGroups: {
          orderBy: { createdAt: 'desc' as const },
          include: {
            items: {
              select: {
                id: true,
                inventoryItemId: true,
                quantity: true,
                status: true,
              },
            },
          },
        },
      },
    });

    if (!checkoutSession) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Checkout session not found',
      });
    }

    if (checkoutSession.status !== CheckoutSessionStatus.open) {
      throw new ConflictException({
        code: ERROR_CODES.INVALID_CHECKOUT_STATE,
        message: `Checkout session must be open to place an order (current status: ${checkoutSession.status})`,
      });
    }

    if (checkoutSession.expiresAt <= now) {
      throw new ConflictException({
        code: ERROR_CODES.CHECKOUT_EXPIRED,
        message: 'Checkout session has expired',
      });
    }

    const cart = await tx.cart.findFirst({
      where: {
        id: checkoutSession.cartId,
        storeId,
      },
      include: CART_ITEM_WITH_VARIANT_INCLUDE,
    });

    if (!cart || cart.status !== CartStatus.active) {
      throw new ConflictException({
        code: ERROR_CODES.INVALID_CHECKOUT_STATE,
        message: 'Checkout cart is no longer active',
      });
    }

    if (cart.items.length === 0) {
      throw new ConflictException({
        code: ERROR_CODES.CART_EMPTY,
        message: 'Checkout cart is empty',
      });
    }

    const requiredTrackedQuantities = new Map<string, number>();
    for (const item of cart.items) {
      const variant = item.variant;
      const product = variant.product;
      if (
        !variant.isActive ||
        product.deletedAt !== null ||
        product.status !== ProductStatus.active
      ) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: `Variant ${variant.sku} is no longer available for purchase`,
        });
      }

      if (!variant.inventoryItem && isProductTrackingRequired(product.metadata)) {
        throw new ConflictException({
          code: ERROR_CODES.INVENTORY_NOT_INITIALIZED,
          message: `Inventory has not been initialized for tracked variant ${variant.sku}`,
        });
      }

      if (variant.inventoryItem?.trackInventory) {
        requiredTrackedQuantities.set(
          variant.inventoryItem.id,
          (requiredTrackedQuantities.get(variant.inventoryItem.id) ?? 0) + item.quantity,
        );
      }
    }

    const activeNonExpiredGroups = checkoutSession.stockReservationGroups.filter(
      (g) => g.status === StockReservationStatus.active && g.expiresAt > now,
    );

    if (requiredTrackedQuantities.size > 0) {
      if (activeNonExpiredGroups.length === 0) {
        const hasExpiredGroup = checkoutSession.stockReservationGroups.some(
          (g) =>
            g.status === StockReservationStatus.expired ||
            (g.status === StockReservationStatus.active && g.expiresAt <= now),
        );
        if (hasExpiredGroup) {
          throw new ConflictException({
            code: ERROR_CODES.RESERVATION_EXPIRED,
            message: 'Checkout stock reservation has expired',
          });
        }
        throw new ConflictException({
          code: ERROR_CODES.INVALID_RESERVATION_STATE,
          message: 'Checkout session lacks an active stock reservation for tracked items',
        });
      }

      const reservedQuantities = new Map<string, number>();
      for (const group of activeNonExpiredGroups) {
        for (const line of group.items) {
          if (line.status === StockReservationStatus.active) {
            reservedQuantities.set(
              line.inventoryItemId,
              (reservedQuantities.get(line.inventoryItemId) ?? 0) + line.quantity,
            );
          }
        }
      }

      for (const [inventoryItemId, neededQty] of requiredTrackedQuantities.entries()) {
        if ((reservedQuantities.get(inventoryItemId) ?? 0) < neededQty) {
          throw new ConflictException({
            code: ERROR_CODES.INVALID_RESERVATION_STATE,
            message: 'Active reservation does not cover all tracked checkout items',
          });
        }
      }
    }

    return {
      checkoutSession,
      cart,
      activeReservationGroupIds: activeNonExpiredGroups.map((g) => g.id),
    };
  }

  /**
   * Module 7 handoff contract: atomically transitions an open, non-expired checkout session to `completed`
   * and converts its active cart once order creation & reservation confirmation succeed.
   */
  async markCheckoutCompleted(
    tx: Prisma.TransactionClient,
    storeId: string,
    checkoutSessionId: string,
    cartId: string,
  ): Promise<void> {
    const now = new Date();
    const updated = await tx.checkoutSession.updateMany({
      where: {
        id: checkoutSessionId,
        storeId,
        status: CheckoutSessionStatus.open,
        expiresAt: { gt: now },
      },
      data: {
        status: CheckoutSessionStatus.completed,
      },
    });

    if (updated.count !== 1) {
      const current = await tx.checkoutSession.findFirst({
        where: { id: checkoutSessionId, storeId },
        select: { status: true, expiresAt: true },
      });
      if (
        current &&
        (current.status === CheckoutSessionStatus.expired ||
          (current.status === CheckoutSessionStatus.open && current.expiresAt <= now))
      ) {
        throw new ConflictException({
          code: ERROR_CODES.CHECKOUT_EXPIRED,
          message: 'Checkout session has expired and cannot be completed',
        });
      }
      throw new ConflictException({
        code: ERROR_CODES.INVALID_CHECKOUT_STATE,
        message: 'Checkout session must be open to complete order placement',
      });
    }

    const cartUpdated = await tx.cart.updateMany({
      where: {
        id: cartId,
        storeId,
        status: CartStatus.active,
      },
      data: {
        status: CartStatus.converted,
        sessionToken: null,
      },
    });

    if (cartUpdated.count !== 1) {
      throw new ConflictException({
        code: ERROR_CODES.INVALID_CHECKOUT_STATE,
        message: 'Checkout cart is no longer active',
      });
    }
  }

  private resolveIdempotencyKey(
    headerValue: string | undefined,
    bodyValue: string | undefined,
  ): string {
    const headerTrimmed = headerValue?.trim();
    const bodyTrimmed = bodyValue?.trim();

    if (headerTrimmed && bodyTrimmed && headerTrimmed !== bodyTrimmed) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [
          {
            field: 'idempotencyKey',
            issue: 'Idempotency-Key header and body idempotencyKey must match when both are set',
          },
        ],
      });
    }

    const resolved = headerTrimmed || bodyTrimmed;
    if (!resolved) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [
          {
            field: 'idempotencyKey',
            issue: 'Idempotency-Key header or idempotencyKey body field is required',
          },
        ],
      });
    }

    if (resolved.length > 128) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [
          {
            field: 'idempotencyKey',
            issue: 'idempotencyKey must not exceed 128 characters',
          },
        ],
      });
    }

    return resolved;
  }

  private async resolveShippingAddress(
    tx: Prisma.TransactionClient,
    storeId: string,
    customerId: string | null,
    shippingAddressId: string | undefined,
    shippingAddressDto: CheckoutAddressDto | undefined,
  ): Promise<{ addressId: string | null; snapshot: Record<string, unknown> }> {
    if (shippingAddressId) {
      if (!customerId) {
        throw new ForbiddenException({
          code: ERROR_CODES.FORBIDDEN,
          message: 'Saved customer shipping addresses require authentication',
        });
      }

      const saved = await tx.customerAddress.findFirst({
        where: {
          id: shippingAddressId,
          storeId,
          customerId,
        },
      });

      if (!saved) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Customer shipping address not found',
        });
      }

      return {
        addressId: saved.id,
        snapshot: {
          recipientName: saved.recipientName,
          phone: saved.phone ?? null,
          line1: saved.line1,
          line2: saved.line2 ?? null,
          city: saved.city,
          state: saved.state,
          postalCode: saved.postalCode,
          countryCode: saved.countryCode,
        },
      };
    }

    return {
      addressId: null,
      snapshot: this.normalizeAddressSnapshot(shippingAddressDto!),
    };
  }

  private normalizeAddressSnapshot(dto: CheckoutAddressDto): Record<string, unknown> {
    return {
      recipientName: dto.recipientName,
      phone: dto.phone ?? null,
      line1: dto.line1,
      line2: dto.line2 ?? null,
      city: dto.city,
      state: dto.state,
      postalCode: dto.postalCode,
      countryCode: dto.countryCode,
    };
  }

  private buildRequestFingerprint(payload: {
    storeId: string;
    cartId: string;
    customerId: string | null;
    customerEmail: string;
    shippingAddressId: string | null;
    shippingAddress: Record<string, unknown>;
    billingAddress: Record<string, unknown>;
    couponCode: string | null;
    notes: string | null;
    currency: string;
    items: Array<{ variantId: string; quantity: number }>;
  }): string {
    const sortedItems = [...payload.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
    return createHash('sha256')
      .update(
        JSON.stringify({
          storeId: payload.storeId,
          cartId: payload.cartId,
          customerId: payload.customerId,
          customerEmail: payload.customerEmail,
          shippingAddressId: payload.shippingAddressId,
          shippingAddress: payload.shippingAddress,
          billingAddress: payload.billingAddress,
          couponCode: payload.couponCode,
          notes: payload.notes,
          currency: payload.currency,
          items: sortedItems,
        }),
      )
      .digest('hex');
  }

  private assertCheckoutOwnership(
    checkout: { customerId: string | null },
    cart: { customerId: string | null; sessionToken: string | null },
    actor: { customerId: string | null; sessionToken: string | undefined },
  ): void {
    if (actor.customerId) {
      const ownerMatches =
        checkout.customerId === actor.customerId || cart.customerId === actor.customerId;
      if (!ownerMatches) {
        throw new ForbiddenException({
          code: ERROR_CODES.FORBIDDEN,
          message: 'You do not have access to this checkout session',
        });
      }
      return;
    }

    if (
      checkout.customerId !== null ||
      cart.customerId !== null ||
      !actor.sessionToken ||
      cart.sessionToken !== actor.sessionToken
    ) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'You do not have access to this guest checkout session',
      });
    }
  }

  private async acquireCheckoutIdempotencyLock(
    tx: Prisma.TransactionClient,
    storeId: string,
    idempotencyKey: string,
  ): Promise<void> {
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(
        hashtext(${`checkout:${storeId}`}),
        hashtext(${idempotencyKey})
      )
    `;
  }

  private mapCheckoutSession(session: CheckoutSessionWithRelations): CheckoutSessionResponseDto {
    const latestGroup = session.stockReservationGroups[0] ?? null;
    return {
      id: session.id,
      storeId: session.storeId,
      cartId: session.cartId,
      customerId: session.customerId,
      customerEmail: session.customerEmail,
      couponId: session.couponId,
      couponCode: session.coupon?.code ?? null,
      shippingAddressId: session.shippingAddressId,
      shippingAddress: (session.shippingAddress as Record<string, unknown> | null) ?? null,
      billingAddress: (session.billingAddress as Record<string, unknown> | null) ?? null,
      notes: session.notes,
      subtotal: formatRequiredMoney(session.subtotal),
      discountTotal: formatRequiredMoney(session.discountTotal),
      taxTotal: formatRequiredMoney(session.taxTotal),
      shippingTotal: formatRequiredMoney(session.shippingTotal),
      grandTotal: formatRequiredMoney(session.grandTotal),
      currency: session.currency,
      status: session.status,
      idempotencyKey: session.idempotencyKey,
      reservationGroup: latestGroup
        ? {
            groupId: latestGroup.id,
            status: latestGroup.status,
            expiresAt: latestGroup.expiresAt.toISOString(),
            itemCount: latestGroup.items.length,
          }
        : null,
      expiresAt: session.expiresAt.toISOString(),
      createdAt: session.createdAt.toISOString(),
      updatedAt: session.updatedAt.toISOString(),
    };
  }
}
