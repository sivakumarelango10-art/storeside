import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CartStatus,
  InventoryMovementReason,
  OrderAddressType,
  OrderStatus,
  PaymentStatus,
  Prisma,
  ProductStatus,
  RefundStatus,
  ShipmentStatus,
  StoreStatus,
} from '@prisma/client';
import { randomBytes, randomUUID } from 'crypto';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { buildPaginationMeta, PaginationMeta } from '../../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { ValidatedEnv } from '../../config/env.validation';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BackgroundQueueService } from '../background-queue/background-queue.service';
import { roundMoney } from '../cart/cart.service';
import { computeVariantStock } from '../catalog/catalog.mapper';
import { assertDemoPaymentsEnabled, isDemoPaymentsAllowed } from '../payments/demo-payment-policy';
import { executeGatewayWithTimeout, isRetryableGatewayError } from '../payments/gateway-execution';
import {
  PAYMENT_GATEWAY_TOKEN,
  PaymentGatewayProvider,
} from '../payments/payment-gateway.interface';
import { PaymentGatewayRegistry } from '../payments/payment-gateway.registry';
import {
  PAYMENT_REFUND_OUTBOX_EVENT,
  RefundLifecycleService,
  ReservedRefundIntent,
} from '../payments/refund-lifecycle.service';
import {
  DEFAULT_DEMO_REFUND_DELAY_MS,
  DEMO_REFUND_OUTBOX_EVENT,
  DemoRefundOutboxPayload,
} from '../payments/refund-processor.service';
import { SupabaseService } from '../supabase/supabase.service';
import {
  CancelOrderDto,
  CheckoutAddressInputDto,
  CheckoutPreviewDto,
  CheckoutPreviewItemDto,
  CheckoutPreviewResponseDto,
  CheckoutPreviewStoreGroupDto,
  CheckoutSubmitResponseDto,
  ListCustomerOrdersQueryDto,
  ListSellerOrdersQueryDto,
  OrderDetailDto,
  OrderRefundViewDto,
  OrderSummaryDto,
  SubmitCheckoutDto,
  UpdateSellerOrderStatusDto,
} from './dto/orders.dto';
import {
  assertCustomerCanCancel,
  assertSellerTransitionAllowed,
  computeStoreOrderTotals,
  CUSTOMER_CANCELLABLE_STATUSES,
  FREE_SHIPPING_THRESHOLD_INR,
  resolveDisplayPaymentState,
  SELLER_ALLOWED_TRANSITIONS,
  STANDARD_TAX_RATE,
} from './order-lifecycle';

const DEMO_DISCLAIMER =
  'Simulated demo payment/refund activity only — no real money or external gateway charge is processed.';

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function generateOrderNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = randomBytes(3).toString('hex').toUpperCase();
  return `SS-${datePart}-${randomPart}`;
}

interface NormalizedShippingAddress {
  recipientName: string;
  phone: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  countryCode: string;
}

const ORDER_DETAIL_INCLUDE = {
  store: {
    select: {
      id: true,
      name: true,
      slug: true,
    },
  },
  items: {
    orderBy: { createdAt: 'asc' as const },
  },
  addresses: true,
  payments: {
    orderBy: { createdAt: 'desc' as const },
    take: 1,
  },
  refunds: {
    orderBy: { createdAt: 'desc' as const },
    take: 1,
  },
  shipments: {
    orderBy: { createdAt: 'desc' as const },
  },
  statusHistory: {
    orderBy: { createdAt: 'asc' as const },
  },
};

type RawOrderWithRelations = Prisma.OrderGetPayload<{
  include: typeof ORDER_DETAIL_INCLUDE;
}>;

/**
 * Authoritative checkout, order lifecycle, customer order history, and seller order management service.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly supabase: SupabaseService,
    @Inject(PAYMENT_GATEWAY_TOKEN)
    private readonly paymentGateway: PaymentGatewayProvider,
    @Optional()
    private readonly configService?: ConfigService<ValidatedEnv, true>,
    @Optional()
    private readonly backgroundQueue?: BackgroundQueueService,
    @Optional()
    private readonly gatewayRegistry?: PaymentGatewayRegistry,
    @Optional()
    private readonly refundLifecycle?: RefundLifecycleService,
  ) {}

  private assertCheckoutPaymentPermitted(dto: SubmitCheckoutDto): void {
    if (this.paymentGateway.isSimulatedDemo || dto.demoPaymentOutcome !== undefined) {
      assertDemoPaymentsEnabled(this.configService);
    }
  }

  private assertRefundDemoModePermitted(): void {
    assertDemoPaymentsEnabled(this.configService);
  }

  private resolveRefundGateway(provider: string): PaymentGatewayProvider {
    const normalized = provider.trim().toLowerCase();
    if (this.gatewayRegistry) {
      return this.gatewayRegistry.getProvider(normalized);
    }
    if (normalized === this.paymentGateway.providerName.trim().toLowerCase()) {
      return this.paymentGateway;
    }
    throw new BadRequestException({
      code: ERROR_CODES.PAYMENT_PROVIDER_UNSUPPORTED,
      message: `Unsupported or unconfigured payment provider "${provider}" for refund initiation`,
    });
  }

  async previewCheckout(
    user: AuthenticatedUser,
    dto: CheckoutPreviewDto,
  ): Promise<CheckoutPreviewResponseDto> {
    const evaluated = await this.evaluateCustomerCarts(user.id, dto.storeId);
    const blockingIssues = [...evaluated.blockingIssues];
    if (this.paymentGateway.isSimulatedDemo && !isDemoPaymentsAllowed(this.configService)) {
      blockingIssues.push('Simulated demo payments are disabled in this environment');
    }

    return {
      stores: evaluated.stores,
      currency: evaluated.currency,
      subtotal: evaluated.subtotal,
      discountTotal: evaluated.discountTotal,
      shippingTotal: evaluated.shippingTotal,
      taxTotal: evaluated.taxTotal,
      grandTotal: evaluated.grandTotal,
      freeShippingThreshold: FREE_SHIPPING_THRESHOLD_INR,
      taxRate: STANDARD_TAX_RATE,
      canCheckout: evaluated.stores.length > 0 && blockingIssues.length === 0,
      blockingIssues,
      isSimulatedDemo: this.paymentGateway.isSimulatedDemo,
      demoDisclaimer: DEMO_DISCLAIMER,
    };
  }

  async submitCheckout(
    user: AuthenticatedUser,
    dto: SubmitCheckoutDto,
    auditMeta?: RequestAuditMeta,
  ): Promise<CheckoutSubmitResponseDto> {
    this.assertCheckoutPaymentPermitted(dto);

    const existingOrders = await this.findOrdersByIdempotencyKey(user.id, dto.idempotencyKey);
    if (existingOrders.length > 0) {
      return this.buildCheckoutSubmitResponse(existingOrders, true);
    }

    const address = await this.resolveShippingAddress(user.id, dto);

    // Evaluate pre-flight availability & totals cleanly before charging/locking
    const preflight = await this.evaluateCustomerCarts(user.id, dto.storeId);
    if (preflight.stores.length === 0) {
      throw new BadRequestException({
        code: ERROR_CODES.CART_EMPTY,
        message: 'Your shopping cart is empty',
      });
    }
    if (preflight.blockingIssues.length > 0) {
      throw new ConflictException({
        code: ERROR_CODES.INSUFFICIENT_STOCK,
        message: preflight.blockingIssues[0] ?? 'Some items in your cart are unavailable',
      });
    }

    if (this.paymentGateway.isSimulatedDemo && dto.demoPaymentOutcome === 'failed') {
      await this.paymentGateway.initiatePayment({
        orderId: 'preflight',
        storeId: preflight.stores[0]!.storeId,
        orderNumber: 'DEMO-FAILED',
        amount: preflight.grandTotal,
        currency: preflight.currency,
        idempotencyKey: dto.idempotencyKey,
        outcome: 'failed',
      });
    }

    interface StagedCheckoutOrder {
      orderId: string;
      storeId: string;
      sessionId: string;
      orderNumber: string;
      paymentId: string;
      grandTotal: number;
      currency: string;
      sessionIdemKey: string;
    }

    let stagedOrders: StagedCheckoutOrder[] = [];
    let replayedOrders: RawOrderWithRelations[] | null = null;
    try {
      const txResult = await this.prisma.$transaction(async (tx) => {
        const insideIdempotent = await tx.order.findMany({
          where: {
            userId: user.id,
            checkoutGroupKey: dto.idempotencyKey,
          },
          include: ORDER_DETAIL_INCLUDE,
          orderBy: { createdAt: 'asc' },
        });
        if (insideIdempotent.length > 0) {
          return { replayedOrders: insideIdempotent, stagedOrders: [] as StagedCheckoutOrder[] };
        }

        const activeCarts = await tx.cart.findMany({
          where: {
            status: CartStatus.active,
            ...(dto.storeId ? { storeId: dto.storeId } : {}),
            customer: { userId: user.id },
          },
          include: {
            customer: true,
            store: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
                defaultCurrency: true,
              },
            },
            items: {
              orderBy: { createdAt: 'asc' },
              include: {
                variant: {
                  include: {
                    inventoryItem: true,
                    product: {
                      select: {
                        id: true,
                        title: true,
                        slug: true,
                        status: true,
                        deletedAt: true,
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        });

        const populatedCarts = activeCarts.filter((c) => c.items.length > 0);
        if (populatedCarts.length === 0) {
          throw new BadRequestException({
            code: ERROR_CODES.CART_EMPTY,
            message: 'Your shopping cart is empty',
          });
        }

        // Collect and lock inventory rows in deterministic variantId order to eliminate deadlocks.
        const allCartItems = populatedCarts.flatMap((c) => c.items);
        const variantIds = Array.from(new Set(allCartItems.map((i) => i.variantId))).sort();
        await this.lockInventoryRowsIfSupported(tx, variantIds);

        const freshVariants = await tx.productVariant.findMany({
          where: { id: { in: variantIds } },
          include: {
            inventoryItem: true,
            product: {
              select: {
                id: true,
                title: true,
                status: true,
                deletedAt: true,
              },
            },
            store: {
              select: {
                id: true,
                name: true,
                status: true,
              },
            },
          },
        });
        const variantById = new Map(freshVariants.map((v) => [v.id, v]));

        // Validate every single item cleanly before committing any mutations.
        for (const item of allCartItems) {
          const v = variantById.get(item.variantId);
          if (
            !v ||
            v.product.deletedAt !== null ||
            !v.isActive ||
            v.product.status !== ProductStatus.active ||
            v.store.status !== StoreStatus.active
          ) {
            throw new ConflictException({
              code: ERROR_CODES.CART_ITEM_UNAVAILABLE,
              message: v
                ? `"${v.product.title}" (${v.title}) is no longer available for purchase`
                : 'One or more cart items are no longer available',
            });
          }

          if (v.inventoryItem?.trackInventory) {
            const available = Math.max(0, v.inventoryItem.onHand - v.inventoryItem.reserved);
            if (item.quantity > available) {
              throw new ConflictException({
                code: ERROR_CODES.INSUFFICIENT_STOCK,
                message: `Insufficient stock for "${v.product.title}" (${v.title}): requested ${item.quantity}, available ${available}`,
              });
            }
          }
        }

        const staged: StagedCheckoutOrder[] = [];

        // Phase 1: short DB transaction — reserve order, inventory, and `unpaid` payment intent
        // without calling external payment gateways inside the transaction.
        for (const cart of populatedCarts) {
          const lineEntries = cart.items.map((item) => {
            const v = variantById.get(item.variantId)!;
            const unitPrice = Number(v.price);
            return {
              cartItem: item,
              variant: v,
              unitPrice,
              lineTotal: roundMoney(unitPrice * item.quantity),
            };
          });

          const totals = computeStoreOrderTotals(
            lineEntries.map((l) => ({
              unitPrice: l.unitPrice,
              quantity: l.cartItem.quantity,
            })),
          );

          const sessionIdemKey = `${user.id}:${dto.idempotencyKey}:${cart.storeId}`;
          const session = await tx.checkoutSession.create({
            data: {
              storeId: cart.storeId,
              cartId: cart.id,
              customerId: cart.customerId,
              userId: user.id,
              subtotal: totals.subtotal,
              discountTotal: totals.discountTotal,
              taxTotal: totals.taxTotal,
              shippingTotal: totals.shippingTotal,
              grandTotal: totals.grandTotal,
              currency: cart.store.defaultCurrency,
              status: 'completed',
              idempotencyKey: sessionIdemKey,
              checkoutGroupKey: dto.idempotencyKey,
              shippingAddressSnapshot: address as unknown as Prisma.InputJsonValue,
              expiresAt: new Date(Date.now() + 30 * 60 * 1000),
            },
          });

          const orderNumber = generateOrderNumber();
          const createdOrder = await tx.order.create({
            data: {
              storeId: cart.storeId,
              orderNumber,
              customerId: cart.customerId,
              userId: user.id,
              checkoutSessionId: session.id,
              checkoutGroupKey: dto.idempotencyKey,
              status: OrderStatus.pending,
              paymentStatus: PaymentStatus.unpaid,
              subtotal: totals.subtotal,
              discountTotal: totals.discountTotal,
              taxTotal: totals.taxTotal,
              shippingTotal: totals.shippingTotal,
              grandTotal: totals.grandTotal,
              currency: cart.store.defaultCurrency,
              notes: dto.notes?.trim() || null,
            },
          });

          await tx.orderItem.createMany({
            data: lineEntries.map((entry) => ({
              storeId: cart.storeId,
              orderId: createdOrder.id,
              productId: entry.variant.product.id,
              variantId: entry.variant.id,
              productTitleSnapshot: entry.variant.product.title,
              variantTitleSnapshot: entry.variant.title,
              skuSnapshot: entry.variant.sku,
              unitPrice: entry.unitPrice,
              quantity: entry.cartItem.quantity,
              lineTotal: entry.lineTotal,
            })),
          });

          await tx.orderAddress.create({
            data: {
              storeId: cart.storeId,
              orderId: createdOrder.id,
              type: OrderAddressType.shipping,
              recipientName: address.recipientName,
              phone: address.phone,
              line1: address.line1,
              line2: address.line2,
              city: address.city,
              state: address.state,
              postalCode: address.postalCode,
              countryCode: address.countryCode,
            },
          });

          // Decrement inventory atomically with ledger entry
          for (const entry of lineEntries) {
            const inv = entry.variant.inventoryItem;
            if (!inv) continue;

            if (inv.trackInventory) {
              const updatedInv = await tx.inventoryItem.updateMany({
                where: {
                  id: inv.id,
                  onHand: { gte: inv.reserved + entry.cartItem.quantity },
                },
                data: {
                  onHand: { decrement: entry.cartItem.quantity },
                },
              });
              if (updatedInv.count !== 1) {
                throw new ConflictException({
                  code: ERROR_CODES.INSUFFICIENT_STOCK,
                  message: `Insufficient stock for "${entry.variant.product.title}" (${entry.variant.title})`,
                });
              }

              await tx.inventoryMovement.create({
                data: {
                  storeId: cart.storeId,
                  inventoryItemId: inv.id,
                  delta: -entry.cartItem.quantity,
                  reason: InventoryMovementReason.sale,
                  referenceType: 'order',
                  referenceId: createdOrder.id,
                  note: `Order ${orderNumber} placed`,
                  actorId: user.id,
                },
              });
            }
          }

          const payment = await tx.payment.create({
            data: {
              storeId: cart.storeId,
              orderId: createdOrder.id,
              checkoutSessionId: session.id,
              provider: this.paymentGateway.providerName,
              providerPaymentId: null,
              idempotencyKey: `pay_${sessionIdemKey}`,
              amount: totals.grandTotal,
              verifiedCapturedAmount: null,
              verifiedCaptureSource: null,
              verifiedCapturedAt: null,
              currency: cart.store.defaultCurrency,
              status: PaymentStatus.unpaid,
              rawMetadata: { lifecycleState: 'initiating' } as Prisma.InputJsonValue,
            },
          });

          await tx.orderStatusHistory.create({
            data: {
              storeId: cart.storeId,
              orderId: createdOrder.id,
              fromStatus: null,
              toStatus: OrderStatus.pending,
              actorId: user.id,
              actorType: 'customer',
              reason: 'Order placed via checkout',
            },
          });

          await tx.cartItem.deleteMany({
            where: { cartId: cart.id },
          });
          await tx.cart.update({
            where: { id: cart.id },
            data: { status: CartStatus.converted },
          });

          staged.push({
            orderId: createdOrder.id,
            storeId: cart.storeId,
            sessionId: session.id,
            orderNumber,
            paymentId: payment.id,
            grandTotal: totals.grandTotal,
            currency: cart.store.defaultCurrency,
            sessionIdemKey,
          });
        }

        return { replayedOrders: null, stagedOrders: staged };
      });
      replayedOrders = txResult.replayedOrders;
      stagedOrders = txResult.stagedOrders;
    } catch (error: unknown) {
      // Recover gracefully if an identical idempotency key raced concurrently
      if (isUniqueConstraintError(error)) {
        const replayed = await this.findOrdersByIdempotencyKey(user.id, dto.idempotencyKey);
        if (replayed.length > 0) {
          return this.buildCheckoutSubmitResponse(replayed, true);
        }
      }
      throw error;
    }

    if (replayedOrders) {
      return this.buildCheckoutSubmitResponse(replayedOrders, true);
    }

    // Phase 2 & Phase 3: execute payment initiation outside DB transactions, then persist result.
    const createdOrders: RawOrderWithRelations[] = [];
    for (const staged of stagedOrders) {
      let paymentResult;
      try {
        paymentResult = await executeGatewayWithTimeout(
          () =>
            this.paymentGateway.initiatePayment({
              orderId: staged.sessionId,
              storeId: staged.storeId,
              orderNumber: staged.orderNumber,
              amount: staged.grandTotal,
              currency: staged.currency,
              idempotencyKey: staged.sessionIdemKey,
              ...(this.paymentGateway.isSimulatedDemo
                ? { outcome: dto.demoPaymentOutcome ?? 'successful' }
                : {}),
            }),
          {
            provider: this.paymentGateway.providerName,
            operationName: 'initiatePayment',
          },
        );
      } catch (error: unknown) {
        if (!isRetryableGatewayError(error)) {
          await this.prisma.$transaction(async (tx) => {
            await tx.payment.update({
              where: { id: staged.paymentId },
              data: { status: PaymentStatus.failed },
            });
            await tx.order.update({
              where: { id: staged.orderId },
              data: { paymentStatus: PaymentStatus.failed },
            });
          });
        }
        throw error;
      }

      const initialOrderStatus =
        paymentResult.status === PaymentStatus.paid ? OrderStatus.confirmed : OrderStatus.pending;
      const isPaidNow = paymentResult.status === PaymentStatus.paid;

      const finalizedOrder = await this.prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: staged.paymentId },
          data: {
            provider: paymentResult.provider,
            providerPaymentId: paymentResult.providerPaymentId,
            status: paymentResult.status,
            verifiedCapturedAmount: isPaidNow ? staged.grandTotal : null,
            verifiedCaptureSource:
              isPaidNow && paymentResult.isSimulatedDemo ? 'demo_simulated' : null,
            verifiedCapturedAt: isPaidNow ? new Date() : null,
            rawMetadata: paymentResult.metadata as Prisma.InputJsonValue,
          },
        });

        await tx.paymentEvent.create({
          data: {
            storeId: staged.storeId,
            paymentId: staged.paymentId,
            providerEventId: paymentResult.providerPaymentId,
            eventType: paymentResult.eventType,
            payload: paymentResult.metadata as Prisma.InputJsonValue,
          },
        });

        await tx.order.update({
          where: { id: staged.orderId },
          data: {
            status: initialOrderStatus,
            paymentStatus: paymentResult.status,
          },
        });

        if (initialOrderStatus === OrderStatus.confirmed) {
          await tx.orderStatusHistory.create({
            data: {
              storeId: staged.storeId,
              orderId: staged.orderId,
              fromStatus: OrderStatus.pending,
              toStatus: OrderStatus.confirmed,
              actorId: null,
              actorType: 'system',
              reason: 'Simulated demo payment confirmed',
            },
          });
        }

        await this.auditService.record(
          {
            storeId: staged.storeId,
            actorId: user.id,
            action: 'order.created',
            resourceType: 'order',
            resourceId: staged.orderId,
            afterData: {
              orderNumber: staged.orderNumber,
              status: initialOrderStatus,
              paymentStatus: paymentResult.status,
              grandTotal: staged.grandTotal,
              currency: staged.currency,
            },
            ipAddress: auditMeta?.ipAddress,
            userAgent: auditMeta?.userAgent,
          },
          tx,
        );

        return tx.order.findUniqueOrThrow({
          where: { id: staged.orderId },
          include: ORDER_DETAIL_INCLUDE,
        });
      });

      createdOrders.push(finalizedOrder);
    }

    return this.buildCheckoutSubmitResponse(createdOrders, false);
  }

  async listCustomerOrders(
    userId: string,
    query: ListCustomerOrdersQueryDto,
  ): Promise<{ items: OrderSummaryDto[]; meta: PaginationMeta }> {
    const where: Prisma.OrderWhereInput = {
      userId,
      ...(query.status ? { status: query.status } : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        include: ORDER_DETAIL_INCLUDE,
        orderBy: { placedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items: rows.map((row) => this.mapOrderSummary(row)),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getCustomerOrder(userId: string, orderId: string): Promise<OrderDetailDto> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: ORDER_DETAIL_INCLUDE,
    });

    if (!order) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Order not found',
      });
    }

    return this.mapOrderDetail(order, false);
  }

  async cancelCustomerOrder(
    userId: string,
    orderId: string,
    dto: CancelOrderDto,
    auditMeta?: RequestAuditMeta,
  ): Promise<OrderDetailDto> {
    const updated = await this.cancelOrderInternal({
      orderId,
      expectedUserId: userId,
      actorId: userId,
      actorType: 'customer',
      reason: dto.reason?.trim() || 'Cancelled by customer',
      auditMeta,
    });
    return this.mapOrderDetail(updated, false);
  }

  async getCustomerOrderRefund(
    userId: string,
    orderId: string,
  ): Promise<{
    orderId: string;
    orderStatus: OrderStatus;
    paymentStatus: PaymentStatus;
    displayPaymentStatus: string;
    refund: OrderRefundViewDto | null;
    isSimulatedDemo: boolean;
    demoDisclaimer: string;
  }> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: {
        refunds: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!order) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Order not found',
      });
    }

    const latestRefund = order.refunds[0] ?? null;
    return {
      orderId: order.id,
      orderStatus: order.status,
      paymentStatus: order.paymentStatus,
      displayPaymentStatus: resolveDisplayPaymentState(order.paymentStatus, latestRefund?.status),
      refund: latestRefund ? this.mapRefundView(latestRefund) : null,
      isSimulatedDemo: true,
      demoDisclaimer: DEMO_DISCLAIMER,
    };
  }

  async listStoreOrders(
    storeId: string,
    query: ListSellerOrdersQueryDto,
  ): Promise<{ items: OrderSummaryDto[]; meta: PaginationMeta }> {
    const search = query.q?.trim();
    const where: Prisma.OrderWhereInput = {
      storeId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
      ...(search
        ? {
            OR: [
              { orderNumber: { contains: search, mode: 'insensitive' } },
              {
                addresses: {
                  some: {
                    recipientName: { contains: search, mode: 'insensitive' },
                  },
                },
              },
              {
                items: {
                  some: {
                    OR: [
                      { productTitleSnapshot: { contains: search, mode: 'insensitive' } },
                      { skuSnapshot: { contains: search, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        include: ORDER_DETAIL_INCLUDE,
        orderBy: { placedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items: rows.map((row) => this.mapOrderSummary(row)),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getStoreOrder(storeId: string, orderId: string): Promise<OrderDetailDto> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, storeId },
      include: ORDER_DETAIL_INCLUDE,
    });

    if (!order) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Order not found in this store',
      });
    }

    return this.mapOrderDetail(order, true);
  }

  async updateStoreOrderStatus(
    storeId: string,
    actorId: string,
    orderId: string,
    dto: UpdateSellerOrderStatusDto,
    auditMeta?: RequestAuditMeta,
  ): Promise<OrderDetailDto> {
    if (dto.status === OrderStatus.cancelled) {
      const cancelled = await this.cancelOrderInternal({
        orderId,
        expectedStoreId: storeId,
        actorId,
        actorType: 'seller',
        reason: dto.reason?.trim() || 'Cancelled by seller',
        auditMeta,
      });
      return this.mapOrderDetail(cancelled, true);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.order.findFirst({
        where: { id: orderId, storeId },
        include: {
          shipments: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      });

      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Order not found in this store',
        });
      }

      assertSellerTransitionAllowed(existing.status, dto.status);

      const now = new Date();
      await tx.order.update({
        where: { id: existing.id },
        data: {
          status: dto.status,
          ...(dto.status === OrderStatus.delivered ? { deliveredAt: now } : {}),
        },
      });

      await tx.orderStatusHistory.create({
        data: {
          storeId,
          orderId: existing.id,
          fromStatus: existing.status,
          toStatus: dto.status,
          actorId,
          actorType: 'seller',
          reason: dto.reason?.trim() || `Status updated to ${dto.status} by seller`,
        },
      });

      if (dto.status === OrderStatus.shipped || dto.status === OrderStatus.delivered) {
        const latestShipment = existing.shipments[0];
        const shipmentStatus =
          dto.status === OrderStatus.delivered
            ? ShipmentStatus.delivered
            : ShipmentStatus.in_transit;

        if (latestShipment) {
          const updatedShipment = await tx.shipment.update({
            where: { id: latestShipment.id },
            data: {
              status: shipmentStatus,
              ...(dto.carrier ? { carrier: dto.carrier } : {}),
              ...(dto.trackingNumber ? { trackingNumber: dto.trackingNumber } : {}),
              ...(dto.status === OrderStatus.shipped && !latestShipment.shippedAt
                ? { shippedAt: now }
                : {}),
              ...(dto.status === OrderStatus.delivered ? { deliveredAt: now } : {}),
            },
          });
          await tx.shipmentEvent.create({
            data: {
              storeId,
              shipmentId: updatedShipment.id,
              status: shipmentStatus,
              description: dto.reason?.trim() || `Order marked ${dto.status}`,
            },
          });
        } else {
          const createdShipment = await tx.shipment.create({
            data: {
              storeId,
              orderId: existing.id,
              carrier: dto.carrier?.trim() || null,
              trackingNumber: dto.trackingNumber?.trim() || null,
              status: shipmentStatus,
              shippedAt: dto.status === OrderStatus.shipped ? now : null,
              deliveredAt: dto.status === OrderStatus.delivered ? now : null,
            },
          });
          await tx.shipmentEvent.create({
            data: {
              storeId,
              shipmentId: createdShipment.id,
              status: shipmentStatus,
              description: dto.reason?.trim() || `Order marked ${dto.status}`,
            },
          });
        }
      }

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'order.status_updated',
          resourceType: 'order',
          resourceId: existing.id,
          beforeData: { status: existing.status },
          afterData: { status: dto.status, reason: dto.reason ?? null },
          ipAddress: auditMeta?.ipAddress,
          userAgent: auditMeta?.userAgent,
        },
        tx,
      );

      return tx.order.findUniqueOrThrow({
        where: { id: existing.id },
        include: ORDER_DETAIL_INCLUDE,
      });
    });

    return this.mapOrderDetail(updated, true);
  }

  private async cancelOrderInternal(params: {
    orderId: string;
    expectedUserId?: string;
    expectedStoreId?: string;
    actorId: string;
    actorType: 'customer' | 'seller';
    reason: string;
    auditMeta?: RequestAuditMeta;
  }): Promise<RawOrderWithRelations> {
    const rawDelayEnv = process.env['DEMO_REFUND_DELAY_MS']?.trim();
    const parsedDelayEnv = rawDelayEnv ? Number(rawDelayEnv) : NaN;
    const refundDelayMs =
      Number.isFinite(parsedDelayEnv) && parsedDelayEnv >= 0
        ? parsedDelayEnv
        : DEFAULT_DEMO_REFUND_DELAY_MS;

    const pendingRefundRef: {
      outbox: { outboxEventId: string; payload: DemoRefundOutboxPayload } | null;
      reserved: ReservedRefundIntent | null;
      fallbackIntent: {
        refundId: string;
        outboxEventId: string | null;
        gateway: PaymentGatewayProvider;
        orderId: string;
        paymentId: string;
        storeId: string;
        amount: number;
        currency: string;
        idempotencyKey: string;
        reason: string;
      } | null;
    } = { outbox: null, reserved: null, fallbackIntent: null };

    const cancelledOrder = await this.prisma.$transaction(async (tx) => {
      pendingRefundRef.outbox = null;
      pendingRefundRef.reserved = null;
      pendingRefundRef.fallbackIntent = null;
      const order = await tx.order.findFirst({
        where: {
          id: params.orderId,
          ...(params.expectedUserId ? { userId: params.expectedUserId } : {}),
          ...(params.expectedStoreId ? { storeId: params.expectedStoreId } : {}),
        },
        include: {
          items: true,
          payments: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
          refunds: {
            where: {
              status: { in: [RefundStatus.pending, RefundStatus.succeeded] },
            },
          },
        },
      });

      if (!order) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Order not found',
        });
      }

      if (params.actorType === 'customer') {
        assertCustomerCanCancel(order.status);
      } else {
        assertSellerTransitionAllowed(order.status, OrderStatus.cancelled);
      }

      // Atomic conditional guard against concurrent cancellation requests
      const now = new Date();
      const claimResult = await tx.order.updateMany({
        where: {
          id: order.id,
          status: order.status,
        },
        data: {
          status: OrderStatus.cancelled,
          cancelledAt: now,
          cancellationReason: params.reason,
        },
      });

      if (claimResult.count !== 1) {
        throw new ConflictException({
          code: ERROR_CODES.ORDER_NOT_CANCELLABLE,
          message: 'Order status changed concurrently and could not be cancelled again',
        });
      }

      // Restore inventory for tracked items
      const variantIds = Array.from(
        new Set(order.items.map((i) => i.variantId).filter((id): id is string => Boolean(id))),
      ).sort();
      if (variantIds.length > 0) {
        await this.lockInventoryRowsIfSupported(tx, variantIds);
        const inventories = await tx.inventoryItem.findMany({
          where: { variantId: { in: variantIds } },
        });
        const invByVariant = new Map(inventories.map((inv) => [inv.variantId, inv]));

        for (const item of order.items) {
          if (!item.variantId) continue;
          const inv = invByVariant.get(item.variantId);
          if (!inv || !inv.trackInventory) continue;

          await tx.inventoryItem.update({
            where: { id: inv.id },
            data: { onHand: { increment: item.quantity } },
          });

          await tx.inventoryMovement.create({
            data: {
              storeId: order.storeId,
              inventoryItemId: inv.id,
              delta: item.quantity,
              reason: InventoryMovementReason.return,
              referenceType: 'order',
              referenceId: order.id,
              note: `Stock restored on order ${order.orderNumber} cancellation`,
              actorId: params.actorId,
            },
          });
        }
      }

      await tx.orderStatusHistory.create({
        data: {
          storeId: order.storeId,
          orderId: order.id,
          fromStatus: order.status,
          toStatus: OrderStatus.cancelled,
          actorId: params.actorId,
          actorType: params.actorType,
          reason: params.reason,
        },
      });

      // Initiate refund against the payment's originating provider if order still has refundable capture balance
      const primaryPayment = order.payments[0];
      if (
        (order.paymentStatus === PaymentStatus.paid ||
          order.paymentStatus === PaymentStatus.partially_refunded) &&
        primaryPayment
      ) {
        const refundGateway = this.resolveRefundGateway(primaryPayment.provider);
        if (refundGateway.isSimulatedDemo) {
          this.assertRefundDemoModePermitted();
        } else if (primaryPayment.verifiedCapturedAmount === null) {
          throw new ConflictException({
            code: ERROR_CODES.PAYMENT_NOT_REFUNDABLE,
            message: 'Non-demo payment lacks verified captured amount and cannot be refunded',
          });
        }

        const hasRefundFindMany =
          typeof (tx.refund as unknown as { findMany?: unknown }).findMany === 'function';
        const existingRefunds = hasRefundFindMany
          ? await tx.refund.findMany({
              where: { paymentId: primaryPayment.id },
              select: { id: true, status: true, amount: true },
            })
          : order.refunds;

        if (existingRefunds.some((r) => r.status === RefundStatus.pending)) {
          throw new ConflictException({
            code: ERROR_CODES.DUPLICATE_REFUND,
            message: 'A refund is already pending for this order',
          });
        }

        const capLimit = roundMoney(
          Number(
            refundGateway.isSimulatedDemo
              ? (primaryPayment.verifiedCapturedAmount ?? primaryPayment.amount)
              : primaryPayment.verifiedCapturedAmount,
          ),
        );
        const alreadySucceeded = roundMoney(
          existingRefunds
            .filter((r) => r.status === RefundStatus.succeeded)
            .reduce((sum, r) => sum + Number(r.amount), 0),
        );
        const remainingRefundable = roundMoney(capLimit - alreadySucceeded);
        const refundAmount = roundMoney(Math.min(Number(order.grandTotal), remainingRefundable));

        if (refundAmount > 0) {
          const refundIdempotencyKey = `refund_${order.id}_${primaryPayment.id}_${randomUUID()}`;

          if (this.refundLifecycle) {
            const processAfterMs = Date.now() + refundDelayMs;
            pendingRefundRef.reserved = await this.refundLifecycle.reserveRefundIntentInTx(
              tx,
              {
                storeId: order.storeId,
                orderId: order.id,
                checkoutSessionId: order.checkoutSessionId,
                paymentId: primaryPayment.id,
                amount: refundAmount,
                currency: order.currency,
                reason: params.reason,
                idempotencyKey: refundIdempotencyKey,
                actorId: params.actorId,
              },
              {
                preloadedPayment: primaryPayment,
                preloadedOrder: {
                  id: order.id,
                  storeId: order.storeId,
                  checkoutSessionId: order.checkoutSessionId,
                  grandTotal: order.grandTotal,
                },
                existingOrderRefunds: existingRefunds,
                ...(refundGateway.isSimulatedDemo
                  ? {
                      existingOutboxEnqueue: async (innerTx, info) => {
                        const processAfter = new Date(processAfterMs).toISOString();
                        const outboxPayload: DemoRefundOutboxPayload = {
                          orderId: order.id,
                          paymentId: info.payment.id,
                          refundId: info.refundId,
                          storeId: info.storeId,
                          processAfter,
                          dispatch: {
                            status: 'pending_dispatch',
                            taskName: null,
                            dispatchedAt: null,
                            attempts: 0,
                            lastError: null,
                          },
                        };
                        const createdOutbox = await innerTx.outboxEvent.create({
                          data: {
                            storeId: info.storeId,
                            aggregateType: 'refund',
                            aggregateId: info.refundId,
                            eventType: DEMO_REFUND_OUTBOX_EVENT,
                            payload: outboxPayload as unknown as Prisma.InputJsonValue,
                          },
                        });
                        pendingRefundRef.outbox = {
                          outboxEventId: createdOutbox.id,
                          payload: outboxPayload,
                        };
                        return createdOutbox.id;
                      },
                    }
                  : {}),
              },
            );
          } else {
            let refund;
            try {
              refund = await tx.refund.create({
                data: {
                  storeId: order.storeId,
                  orderId: order.id,
                  checkoutSessionId: order.checkoutSessionId,
                  paymentId: primaryPayment.id,
                  provider: primaryPayment.provider,
                  providerRefundId: null,
                  idempotencyKey: refundIdempotencyKey,
                  providerAttemptState: 'initiating',
                  amount: refundAmount,
                  currency: order.currency,
                  reason: params.reason,
                  status: RefundStatus.pending,
                  createdById: params.actorId,
                },
              });
            } catch (error: unknown) {
              if (isUniqueConstraintError(error)) {
                throw new ConflictException({
                  code: ERROR_CODES.DUPLICATE_REFUND,
                  message: 'A refund has already been requested for this order',
                });
              }
              throw error;
            }

            let outboxEventId: string | null = null;
            if (refundGateway.isSimulatedDemo) {
              const processAfterMs = Date.now() + refundDelayMs;
              const processAfter = new Date(processAfterMs).toISOString();
              const outboxPayload: DemoRefundOutboxPayload = {
                orderId: order.id,
                paymentId: primaryPayment.id,
                refundId: refund.id,
                storeId: order.storeId,
                processAfter,
                dispatch: {
                  status: 'pending_dispatch',
                  taskName: null,
                  dispatchedAt: null,
                  attempts: 0,
                  lastError: null,
                },
              };
              const createdOutbox = await tx.outboxEvent.create({
                data: {
                  storeId: order.storeId,
                  aggregateType: 'refund',
                  aggregateId: refund.id,
                  eventType: DEMO_REFUND_OUTBOX_EVENT,
                  payload: outboxPayload as unknown as Prisma.InputJsonValue,
                },
              });
              outboxEventId = createdOutbox.id;
              pendingRefundRef.outbox = {
                outboxEventId: createdOutbox.id,
                payload: outboxPayload,
              };
            } else {
              const createdOutbox = await tx.outboxEvent.create({
                data: {
                  storeId: order.storeId,
                  aggregateType: 'refund',
                  aggregateId: refund.id,
                  eventType: PAYMENT_REFUND_OUTBOX_EVENT,
                  payload: {
                    orderId: order.id,
                    paymentId: primaryPayment.id,
                    refundId: refund.id,
                    storeId: order.storeId,
                    provider: primaryPayment.provider,
                    amount: refundAmount,
                    currency: order.currency,
                  } as Prisma.InputJsonValue,
                },
              });
              outboxEventId = createdOutbox.id;
            }

            pendingRefundRef.fallbackIntent = {
              refundId: refund.id,
              outboxEventId,
              gateway: refundGateway,
              orderId: order.id,
              paymentId: primaryPayment.id,
              storeId: order.storeId,
              amount: refundAmount,
              currency: order.currency,
              idempotencyKey: refundIdempotencyKey,
              reason: params.reason,
            };
          }
        }
      }

      await this.auditService.record(
        {
          storeId: order.storeId,
          actorId: params.actorId,
          action: 'order.cancelled',
          resourceType: 'order',
          resourceId: order.id,
          beforeData: { status: order.status, paymentStatus: order.paymentStatus },
          afterData: {
            status: OrderStatus.cancelled,
            reason: params.reason,
            actorType: params.actorType,
          },
          ipAddress: params.auditMeta?.ipAddress,
          userAgent: params.auditMeta?.userAgent,
        },
        tx,
      );

      return tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: ORDER_DETAIL_INCLUDE,
      });
    });

    let finalizedRefundStatus: RefundStatus = RefundStatus.pending;

    if (pendingRefundRef.reserved && this.refundLifecycle) {
      try {
        const finalized = await this.refundLifecycle.completeTwoPhaseRefundInitiation({
          ...pendingRefundRef.reserved,
          actorId: params.actorId,
        });
        finalizedRefundStatus = finalized.refund.status;
      } catch {
        // Order cancellation and durable `initiating` refund + outbox intent remain committed
        // so workers/reconciler safely recover transient gateway failures without data loss.
      }
    } else if (pendingRefundRef.fallbackIntent) {
      const intent = pendingRefundRef.fallbackIntent;
      try {
        const refundInit = await executeGatewayWithTimeout(
          () =>
            intent.gateway.initiateRefund({
              orderId: intent.orderId,
              paymentId: intent.paymentId,
              storeId: intent.storeId,
              amount: intent.amount,
              currency: intent.currency,
              reason: intent.reason,
              idempotencyKey: intent.idempotencyKey,
            }),
          {
            provider: intent.gateway.providerName,
            operationName: 'initiateRefund',
          },
        );
        const initialStatus = refundInit.initialStatus ?? RefundStatus.pending;
        finalizedRefundStatus = initialStatus;

        await this.prisma.$transaction(async (tx) => {
          await tx.refund.updateMany({
            where: { id: intent.refundId, status: RefundStatus.pending },
            data: {
              status: initialStatus,
              providerRefundId: refundInit.providerRefundId ?? null,
              providerAttemptState:
                initialStatus === RefundStatus.succeeded
                  ? 'succeeded'
                  : initialStatus === RefundStatus.failed
                    ? 'failed'
                    : 'queued',
              ...(initialStatus === RefundStatus.succeeded ? { completedAt: new Date() } : {}),
            },
          });
          await tx.paymentEvent.create({
            data: {
              storeId: intent.storeId,
              paymentId: intent.paymentId,
              providerEventId: refundInit.providerRefundId ?? null,
              eventType: refundInit.eventType,
              payload: refundInit.metadata as Prisma.InputJsonValue,
            },
          });
          if (initialStatus !== RefundStatus.pending && intent.outboxEventId) {
            await tx.outboxEvent.updateMany({
              where: { id: intent.outboxEventId, processedAt: null },
              data: { processedAt: new Date() },
            });
          }
        });
      } catch {
        // Outbox remains queued for worker recovery on transient gateway failure.
      }
    }

    if (
      finalizedRefundStatus === RefundStatus.pending &&
      pendingRefundRef.outbox &&
      this.backgroundQueue
    ) {
      await this.backgroundQueue.dispatchDemoRefundAfterCommit(pendingRefundRef.outbox);
    }

    if (pendingRefundRef.reserved || pendingRefundRef.fallbackIntent) {
      return this.prisma.order.findUniqueOrThrow({
        where: { id: cancelledOrder.id },
        include: ORDER_DETAIL_INCLUDE,
      });
    }

    return cancelledOrder;
  }

  private async lockInventoryRowsIfSupported(
    tx: Prisma.TransactionClient,
    variantIds: readonly string[],
  ): Promise<void> {
    if (variantIds.length === 0) return;
    if (typeof tx.$queryRawUnsafe !== 'function') {
      return;
    }
    const placeholders = variantIds.map((_, idx) => `$${idx + 1}::uuid`).join(', ');
    await tx.$queryRawUnsafe(
      `SELECT id FROM public.inventory_items WHERE variant_id IN (${placeholders}) ORDER BY id FOR UPDATE`,
      ...variantIds,
    );
  }

  private async findOrdersByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<RawOrderWithRelations[]> {
    return this.prisma.order.findMany({
      where: {
        userId,
        checkoutGroupKey: idempotencyKey,
      },
      include: ORDER_DETAIL_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });
  }

  private buildCheckoutSubmitResponse(
    orders: RawOrderWithRelations[],
    idempotentReplay: boolean,
  ): CheckoutSubmitResponseDto {
    const mapped = orders.map((o) => this.mapOrderDetail(o, false));
    const grandTotal = mapped.reduce((sum, o) => roundMoney(sum + o.grandTotal), 0);
    return {
      idempotentReplay,
      orders: mapped,
      grandTotal,
      currency: mapped[0]?.currency ?? 'INR',
      isSimulatedDemo: true,
      demoDisclaimer: DEMO_DISCLAIMER,
    };
  }

  private async resolveShippingAddress(
    userId: string,
    dto: SubmitCheckoutDto,
  ): Promise<NormalizedShippingAddress> {
    if (dto.addressId) {
      const saved = await this.prisma.userAddress.findFirst({
        where: { id: dto.addressId, userId },
      });
      if (!saved) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Selected delivery address not found',
        });
      }
      return {
        recipientName: saved.recipientName,
        phone: saved.phone,
        line1: saved.line1,
        line2: saved.line2,
        city: saved.city,
        state: saved.state,
        postalCode: saved.postalCode,
        countryCode: saved.countryCode,
      };
    }

    if (!dto.address) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'A delivery addressId or inline address is required to place an order',
      });
    }

    const input: CheckoutAddressInputDto = dto.address;
    const normalized: NormalizedShippingAddress = {
      recipientName: input.recipientName.trim(),
      phone: input.phone?.trim() || null,
      line1: input.line1.trim(),
      line2: input.line2?.trim() || null,
      city: input.city.trim(),
      state: input.state.trim(),
      postalCode: input.postalCode.trim(),
      countryCode: (input.countryCode ?? 'IN').toUpperCase(),
    };

    if (dto.saveAddress) {
      await this.prisma.$transaction(async (tx) => {
        const count = await tx.userAddress.count({ where: { userId } });
        await tx.userAddress.create({
          data: {
            userId,
            label: input.label?.trim() || null,
            ...normalized,
            isDefault: count === 0,
          },
        });
      });
    }

    return normalized;
  }

  private async evaluateCustomerCarts(userId: string, storeId?: string) {
    const carts = await this.prisma.cart.findMany({
      where: {
        status: CartStatus.active,
        ...(storeId ? { storeId } : {}),
        customer: { userId },
      },
      include: {
        store: {
          select: {
            id: true,
            name: true,
            slug: true,
            status: true,
            defaultCurrency: true,
          },
        },
        items: {
          orderBy: { createdAt: 'asc' },
          include: {
            variant: {
              include: {
                inventoryItem: true,
                product: {
                  include: {
                    media: {
                      orderBy: [{ isPrimary: 'desc' as const }, { sortOrder: 'asc' as const }],
                      take: 1,
                    },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const stores: CheckoutPreviewStoreGroupDto[] = [];
    const blockingIssues: string[] = [];
    let totalSubtotal = 0;
    let totalShipping = 0;
    let totalTax = 0;
    let totalDiscount = 0;
    let totalGrand = 0;

    for (const cart of carts) {
      if (cart.items.length === 0) continue;

      const items: CheckoutPreviewItemDto[] = [];
      for (const item of cart.items) {
        const { variant } = item;
        const { product } = variant;
        const { availableStock, inStock } = computeVariantStock(variant.inventoryItem);
        const unitPrice = Number(variant.price);
        const lineTotal = roundMoney(unitPrice * item.quantity);

        const entityActive =
          cart.store.status === StoreStatus.active &&
          product.status === ProductStatus.active &&
          product.deletedAt === null &&
          variant.isActive;

        let isAvailable = true;
        let blockingReason: string | null = null;

        if (!entityActive) {
          isAvailable = false;
          blockingReason = `"${product.title}" (${variant.title}) is no longer active`;
          blockingIssues.push(blockingReason);
        } else if (!inStock || availableStock === 0) {
          isAvailable = false;
          blockingReason = `"${product.title}" (${variant.title}) is out of stock`;
          blockingIssues.push(blockingReason);
        } else if (availableStock !== null && item.quantity > availableStock) {
          blockingReason = `Only ${availableStock} unit(s) available for "${product.title}" (${variant.title})`;
          blockingIssues.push(blockingReason);
        }

        const media = product.media[0];
        items.push({
          cartItemId: item.id,
          productId: product.id,
          productTitle: product.title,
          productSlug: product.slug,
          variantId: variant.id,
          variantTitle: variant.title,
          sku: variant.sku,
          imageUrl: media ? this.supabase.getPublicProductMediaUrl(media.storagePath) : null,
          quantity: item.quantity,
          unitPrice,
          lineTotal,
          currency: product.currency || cart.store.defaultCurrency,
          inStock,
          availableStock,
          isAvailable,
          blockingReason,
        });
      }

      const totals = computeStoreOrderTotals(
        items.map((i) => ({ unitPrice: i.unitPrice, quantity: i.quantity })),
      );
      totalSubtotal = roundMoney(totalSubtotal + totals.subtotal);
      totalShipping = roundMoney(totalShipping + totals.shippingTotal);
      totalTax = roundMoney(totalTax + totals.taxTotal);
      totalDiscount = roundMoney(totalDiscount + totals.discountTotal);
      totalGrand = roundMoney(totalGrand + totals.grandTotal);

      stores.push({
        storeId: cart.store.id,
        storeName: cart.store.name,
        storeSlug: cart.store.slug,
        currency: cart.store.defaultCurrency,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        shippingTotal: totals.shippingTotal,
        taxTotal: totals.taxTotal,
        grandTotal: totals.grandTotal,
        items,
      });
    }

    return {
      stores,
      currency: stores[0]?.currency ?? 'INR',
      subtotal: totalSubtotal,
      discountTotal: totalDiscount,
      shippingTotal: totalShipping,
      taxTotal: totalTax,
      grandTotal: totalGrand,
      blockingIssues,
    };
  }

  private mapRefundView(refund: RawOrderWithRelations['refunds'][number]): OrderRefundViewDto {
    const displayStatus =
      refund.status === RefundStatus.pending
        ? 'refund_pending'
        : refund.status === RefundStatus.succeeded
          ? 'refunded'
          : 'failed';
    return {
      id: refund.id,
      paymentId: refund.paymentId,
      providerRefundId: refund.providerRefundId,
      amount: Number(refund.amount),
      currency: refund.currency,
      reason: refund.reason,
      status: refund.status,
      displayStatus,
      isSimulatedDemo: true,
      disclaimer: DEMO_DISCLAIMER,
      completedAt: refund.completedAt ? refund.completedAt.toISOString() : null,
      createdAt: refund.createdAt.toISOString(),
    };
  }

  private mapOrderSummary(order: RawOrderWithRelations): OrderSummaryDto {
    const latestRefund = order.refunds[0] ?? null;
    const itemCount = order.items.reduce((sum, i) => sum + i.quantity, 0);
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      storeId: order.store.id,
      storeName: order.store.name,
      storeSlug: order.store.slug,
      status: order.status,
      paymentStatus: order.paymentStatus,
      displayPaymentStatus: resolveDisplayPaymentState(order.paymentStatus, latestRefund?.status),
      refundStatus: latestRefund?.status ?? null,
      subtotal: Number(order.subtotal),
      discountTotal: Number(order.discountTotal),
      shippingTotal: Number(order.shippingTotal),
      taxTotal: Number(order.taxTotal),
      grandTotal: Number(order.grandTotal),
      currency: order.currency,
      itemCount,
      itemsPreview: order.items.slice(0, 3).map((item) => ({
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        productTitle: item.productTitleSnapshot,
        variantTitle: item.variantTitleSnapshot,
        sku: item.skuSnapshot,
        unitPrice: Number(item.unitPrice),
        quantity: item.quantity,
        lineTotal: Number(item.lineTotal),
      })),
      canCancel: CUSTOMER_CANCELLABLE_STATUSES.has(order.status),
      isSimulatedDemo: true,
      placedAt: order.placedAt.toISOString(),
      cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
      deliveredAt: order.deliveredAt ? order.deliveredAt.toISOString() : null,
      refundedAt: order.refundedAt ? order.refundedAt.toISOString() : null,
    };
  }

  private mapOrderDetail(order: RawOrderWithRelations, isSellerView: boolean): OrderDetailDto {
    const summary = this.mapOrderSummary(order);
    const shipping = order.addresses.find((a) => a.type === OrderAddressType.shipping) ?? null;
    const payment = order.payments[0] ?? null;
    const refund = order.refunds[0] ?? null;

    return {
      ...summary,
      notes: order.notes,
      cancellationReason: order.cancellationReason,
      allowedNextStatuses: isSellerView ? (SELLER_ALLOWED_TRANSITIONS[order.status] ?? []) : [],
      items: order.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        productTitle: item.productTitleSnapshot,
        variantTitle: item.variantTitleSnapshot,
        sku: item.skuSnapshot,
        unitPrice: Number(item.unitPrice),
        quantity: item.quantity,
        lineTotal: Number(item.lineTotal),
      })),
      shippingAddress: shipping
        ? {
            type: shipping.type,
            recipientName: shipping.recipientName,
            phone: shipping.phone,
            line1: shipping.line1,
            line2: shipping.line2,
            city: shipping.city,
            state: shipping.state,
            postalCode: shipping.postalCode,
            countryCode: shipping.countryCode,
          }
        : null,
      payment: payment
        ? {
            id: payment.id,
            provider: payment.provider,
            providerPaymentId: payment.providerPaymentId,
            amount: Number(payment.amount),
            currency: payment.currency,
            status: payment.status,
            displayStatus: resolveDisplayPaymentState(payment.status, refund?.status),
            isSimulatedDemo: true,
            disclaimer: DEMO_DISCLAIMER,
            createdAt: payment.createdAt.toISOString(),
          }
        : null,
      refund: refund ? this.mapRefundView(refund) : null,
      shipments: order.shipments.map((s) => ({
        id: s.id,
        carrier: s.carrier,
        trackingNumber: s.trackingNumber,
        status: s.status,
        shippedAt: s.shippedAt ? s.shippedAt.toISOString() : null,
        deliveredAt: s.deliveredAt ? s.deliveredAt.toISOString() : null,
      })),
      statusHistory: order.statusHistory.map((h) => ({
        id: h.id,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        actorType: h.actorType,
        reason: h.reason,
        createdAt: h.createdAt.toISOString(),
      })),
      demoDisclaimer: DEMO_DISCLAIMER,
    };
  }
}
