import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CartStatus, ProductStatus, StoreStatus } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../database/prisma.service';
import { computeVariantStock } from '../catalog/catalog.mapper';
import { SupabaseService } from '../supabase/supabase.service';
import {
  AddCartItemDto,
  CartItemAvailabilityStatus,
  CartLineItemDto,
  CartResponseDto,
  CartStoreGroupDto,
  CartWarningDto,
  MergeCartDto,
  UpdateCartItemDto,
} from './dto/cart.dto';

export function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

const CART_INCLUDE = {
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
    orderBy: { createdAt: 'asc' as const },
    include: {
      variant: {
        include: {
          inventoryItem: true,
          product: {
            include: {
              media: {
                orderBy: [
                  { isPrimary: 'desc' as const },
                  { sortOrder: 'asc' as const },
                  { createdAt: 'asc' as const },
                ],
                take: 1,
              },
            },
          },
        },
      },
    },
  },
};

/**
 * Persistent customer multi-store shopping cart service.
 * Always computes authoritative pricing, product/store status, and live inventory server-side.
 */
@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly supabase: SupabaseService,
  ) {}

  async getCart(
    user: AuthenticatedUser,
    warnings: CartWarningDto[] = [],
  ): Promise<CartResponseDto> {
    const carts = await this.prisma.cart.findMany({
      where: {
        status: CartStatus.active,
        customer: {
          userId: user.id,
        },
      },
      include: CART_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });

    return this.buildCartResponse(carts, warnings);
  }

  async addItem(user: AuthenticatedUser, dto: AddCartItemDto): Promise<CartResponseDto> {
    await this.prisma.$transaction(async (tx) => {
      const variant = await tx.productVariant.findUnique({
        where: { id: dto.variantId },
        include: {
          inventoryItem: true,
          store: {
            select: {
              id: true,
              name: true,
              status: true,
              defaultCurrency: true,
            },
          },
          product: {
            select: {
              id: true,
              title: true,
              status: true,
              deletedAt: true,
            },
          },
        },
      });

      if (!variant || variant.product.deletedAt !== null) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Product variant not found',
        });
      }

      if (
        !variant.isActive ||
        variant.product.status !== ProductStatus.active ||
        variant.store.status !== StoreStatus.active
      ) {
        throw new ConflictException({
          code: ERROR_CODES.CART_ITEM_UNAVAILABLE,
          message: 'This product variant is currently unavailable for purchase',
        });
      }

      const { availableStock, inStock } = computeVariantStock(variant.inventoryItem);
      if (!inStock) {
        throw new ConflictException({
          code: ERROR_CODES.INSUFFICIENT_STOCK,
          message: `${variant.product.title} (${variant.title}) is out of stock`,
        });
      }

      const customer = await this.ensureCustomerRecord(tx, variant.storeId, user);

      let cart = await tx.cart.findFirst({
        where: {
          storeId: variant.storeId,
          customerId: customer.id,
          status: CartStatus.active,
        },
      });

      if (!cart) {
        cart = await tx.cart.create({
          data: {
            storeId: variant.storeId,
            customerId: customer.id,
            currency: variant.store.defaultCurrency,
            status: CartStatus.active,
          },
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

      const nextQuantity = Math.min(99, (existingItem?.quantity ?? 0) + dto.quantity);
      if (availableStock !== null && nextQuantity > availableStock) {
        throw new ConflictException({
          code: ERROR_CODES.INSUFFICIENT_STOCK,
          message: `Only ${availableStock} unit(s) available for ${variant.product.title} (${variant.title})`,
        });
      }

      if (existingItem) {
        await tx.cartItem.update({
          where: { id: existingItem.id },
          data: { quantity: nextQuantity },
        });
      } else {
        await tx.cartItem.create({
          data: {
            storeId: variant.storeId,
            cartId: cart.id,
            variantId: variant.id,
            quantity: nextQuantity,
          },
        });
      }
    });

    return this.getCart(user);
  }

  async updateItemQuantity(
    user: AuthenticatedUser,
    itemId: string,
    dto: UpdateCartItemDto,
  ): Promise<CartResponseDto> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.cartItem.findUnique({
        where: { id: itemId },
        include: {
          cart: {
            include: {
              customer: {
                select: { userId: true },
              },
              store: {
                select: { status: true },
              },
            },
          },
          variant: {
            include: {
              inventoryItem: true,
              product: {
                select: { title: true, status: true, deletedAt: true },
              },
            },
          },
        },
      });

      if (
        !existing ||
        existing.cart.status !== CartStatus.active ||
        existing.cart.customer?.userId !== user.id
      ) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Cart item not found',
        });
      }

      if (dto.quantity === 0) {
        await tx.cartItem.delete({ where: { id: itemId } });
        return;
      }

      if (
        !existing.variant.isActive ||
        existing.variant.product.deletedAt !== null ||
        existing.variant.product.status !== ProductStatus.active ||
        existing.cart.store.status !== StoreStatus.active
      ) {
        throw new ConflictException({
          code: ERROR_CODES.CART_ITEM_UNAVAILABLE,
          message: 'This product variant is no longer available. Please remove it from your cart.',
        });
      }

      const { availableStock, inStock } = computeVariantStock(existing.variant.inventoryItem);
      if (!inStock || (availableStock !== null && dto.quantity > availableStock)) {
        const availableText = availableStock ?? 0;
        throw new ConflictException({
          code: ERROR_CODES.INSUFFICIENT_STOCK,
          message: `Only ${availableText} unit(s) currently available for ${existing.variant.product.title}`,
        });
      }

      await tx.cartItem.update({
        where: { id: itemId },
        data: { quantity: dto.quantity },
      });
    });

    return this.getCart(user);
  }

  async removeItem(user: AuthenticatedUser, itemId: string): Promise<CartResponseDto> {
    const deleted = await this.prisma.cartItem.deleteMany({
      where: {
        id: itemId,
        cart: {
          status: CartStatus.active,
          customer: {
            userId: user.id,
          },
        },
      },
    });

    if (deleted.count === 0) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Cart item not found',
      });
    }

    return this.getCart(user);
  }

  async clearCart(user: AuthenticatedUser, storeId?: string): Promise<CartResponseDto> {
    const carts = await this.prisma.cart.findMany({
      where: {
        status: CartStatus.active,
        ...(storeId ? { storeId } : {}),
        customer: {
          userId: user.id,
        },
      },
      select: { id: true },
    });

    if (carts.length > 0) {
      await this.prisma.cartItem.deleteMany({
        where: {
          cartId: { in: carts.map((c) => c.id) },
        },
      });
    }

    return this.getCart(user);
  }

  async mergeGuestCart(user: AuthenticatedUser, dto: MergeCartDto): Promise<CartResponseDto> {
    const warnings: CartWarningDto[] = [];
    if (dto.items.length === 0) {
      return this.getCart(user);
    }

    // Deduplicate incoming variant quantities safely
    const combinedByVariant = new Map<
      string,
      { variantId: string; quantity: number; expectedUnitPrice?: number }
    >();
    for (const entry of dto.items) {
      const existing = combinedByVariant.get(entry.variantId);
      if (existing) {
        existing.quantity = Math.min(99, existing.quantity + entry.quantity);
      } else {
        combinedByVariant.set(entry.variantId, {
          variantId: entry.variantId,
          quantity: entry.quantity,
          expectedUnitPrice: entry.expectedUnitPrice,
        });
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const variants = await tx.productVariant.findMany({
        where: {
          id: { in: Array.from(combinedByVariant.keys()) },
        },
        include: {
          inventoryItem: true,
          store: {
            select: {
              id: true,
              name: true,
              status: true,
              defaultCurrency: true,
            },
          },
          product: {
            select: {
              id: true,
              title: true,
              status: true,
              deletedAt: true,
            },
          },
        },
      });

      const variantById = new Map(variants.map((v) => [v.id, v]));

      for (const reqItem of combinedByVariant.values()) {
        const variant = variantById.get(reqItem.variantId);
        if (
          !variant ||
          variant.product.deletedAt !== null ||
          !variant.isActive ||
          variant.product.status !== ProductStatus.active ||
          variant.store.status !== StoreStatus.active
        ) {
          warnings.push({
            variantId: reqItem.variantId,
            code: ERROR_CODES.CART_ITEM_UNAVAILABLE,
            message: variant
              ? `"${variant.product.title}" is no longer available and was skipped.`
              : 'One item from your guest bag is no longer available and was skipped.',
          });
          continue;
        }

        const livePrice = Number(variant.price);
        if (
          typeof reqItem.expectedUnitPrice === 'number' &&
          Math.abs(livePrice - reqItem.expectedUnitPrice) > 0.01
        ) {
          warnings.push({
            variantId: variant.id,
            code: 'PRICE_UPDATED',
            message: `Price for "${variant.product.title}" (${variant.title}) updated to ${variant.store.defaultCurrency} ${livePrice.toFixed(2)}.`,
          });
        }

        const { availableStock, inStock } = computeVariantStock(variant.inventoryItem);
        if (!inStock || availableStock === 0) {
          warnings.push({
            variantId: variant.id,
            code: ERROR_CODES.INSUFFICIENT_STOCK,
            message: `"${variant.product.title}" (${variant.title}) is out of stock and could not be merged.`,
          });
          continue;
        }

        const customer = await this.ensureCustomerRecord(tx, variant.storeId, user);
        let cart = await tx.cart.findFirst({
          where: {
            storeId: variant.storeId,
            customerId: customer.id,
            status: CartStatus.active,
          },
        });
        if (!cart) {
          cart = await tx.cart.create({
            data: {
              storeId: variant.storeId,
              customerId: customer.id,
              currency: variant.store.defaultCurrency,
              status: CartStatus.active,
            },
          });
        }

        const existingCartItem = await tx.cartItem.findUnique({
          where: {
            cartId_variantId: {
              cartId: cart.id,
              variantId: variant.id,
            },
          },
        });

        const desired = Math.min(99, (existingCartItem?.quantity ?? 0) + reqItem.quantity);
        const capped = availableStock === null ? desired : Math.min(desired, availableStock);
        if (availableStock !== null && desired > availableStock) {
          warnings.push({
            variantId: variant.id,
            code: ERROR_CODES.INSUFFICIENT_STOCK,
            message: `Quantity for "${variant.product.title}" (${variant.title}) adjusted to ${capped} (max available stock).`,
          });
        }

        if (capped <= 0) {
          continue;
        }

        if (existingCartItem) {
          await tx.cartItem.update({
            where: { id: existingCartItem.id },
            data: { quantity: capped },
          });
        } else {
          await tx.cartItem.create({
            data: {
              storeId: variant.storeId,
              cartId: cart.id,
              variantId: variant.id,
              quantity: capped,
            },
          });
        }
      }
    });

    return this.getCart(user, warnings);
  }

  private async ensureCustomerRecord(
    tx: Pick<PrismaService, 'customer'>,
    storeId: string,
    user: AuthenticatedUser,
  ) {
    const normalizedEmail = user.email.trim().toLowerCase();
    const existingByUser = await tx.customer.findFirst({
      where: { storeId, userId: user.id },
    });
    if (existingByUser) {
      return existingByUser;
    }

    const existingByEmail = await tx.customer.findUnique({
      where: {
        storeId_email: {
          storeId,
          email: normalizedEmail,
        },
      },
    });
    if (existingByEmail) {
      return tx.customer.update({
        where: { id: existingByEmail.id },
        data: {
          userId: user.id,
          ...(user.fullName && !existingByEmail.fullName ? { fullName: user.fullName } : {}),
        },
      });
    }

    return tx.customer.create({
      data: {
        storeId,
        userId: user.id,
        email: normalizedEmail,
        fullName: user.fullName ?? null,
      },
    });
  }

  private buildCartResponse(
    carts: Array<
      Awaited<ReturnType<PrismaService['cart']['findMany']>>[number] & {
        store: {
          id: string;
          name: string;
          slug: string;
          status: StoreStatus;
          defaultCurrency: string;
        };
        items: Array<{
          id: string;
          cartId: string;
          storeId: string;
          variantId: string;
          quantity: number;
          variant: {
            id: string;
            title: string;
            sku: string;
            price: unknown;
            compareAtPrice: unknown;
            isActive: boolean;
            inventoryItem: {
              id: string;
              variantId: string;
              onHand: number;
              reserved: number;
              lowStockThreshold: number;
              trackInventory: boolean;
              updatedAt: Date;
            } | null;
            product: {
              id: string;
              title: string;
              slug: string;
              status: ProductStatus;
              currency: string;
              deletedAt: Date | null;
              media: Array<{
                storagePath: string;
                altText: string | null;
              }>;
            };
          };
        }>;
      }
    >,
    warnings: CartWarningDto[],
  ): CartResponseDto {
    const stores: CartStoreGroupDto[] = [];
    const allItems: CartLineItemDto[] = [];
    let totalQuantity = 0;
    let totalSubtotal = 0;
    let hasBlockingIssues = false;

    for (const cart of carts) {
      if (cart.items.length === 0) continue;
      const storeItems: CartLineItemDto[] = [];
      let storeSubtotal = 0;
      let storeItemCount = 0;

      for (const item of cart.items) {
        const { variant } = item;
        const { product } = variant;
        const { availableStock, inStock } = computeVariantStock(variant.inventoryItem);
        const unitPrice = Number(variant.price);
        const compareAtPrice =
          variant.compareAtPrice !== null && variant.compareAtPrice !== undefined
            ? Number(variant.compareAtPrice)
            : null;
        const storeActive = cart.store.status === StoreStatus.active;
        const productActive = product.status === ProductStatus.active && product.deletedAt === null;
        const variantActive = variant.isActive;
        const isPurchasableEntity = storeActive && productActive && variantActive;

        let availabilityStatus: CartItemAvailabilityStatus = 'in_stock';
        let blockingReason: string | null = null;
        let isAvailable = true;

        if (!isPurchasableEntity) {
          availabilityStatus = 'unavailable';
          blockingReason = !storeActive
            ? `${cart.store.name} is currently unavailable`
            : `${product.title} (${variant.title}) is no longer active`;
          isAvailable = false;
          hasBlockingIssues = true;
        } else if (!inStock || availableStock === 0) {
          availabilityStatus = 'out_of_stock';
          blockingReason = `${product.title} (${variant.title}) is out of stock`;
          isAvailable = false;
          hasBlockingIssues = true;
        } else if (availableStock !== null && item.quantity > availableStock) {
          availabilityStatus = 'insufficient_stock';
          blockingReason = `Only ${availableStock} unit(s) remaining in stock`;
          isAvailable = true;
          hasBlockingIssues = true;
        } else if (
          variant.inventoryItem?.trackInventory &&
          availableStock !== null &&
          availableStock <= variant.inventoryItem.lowStockThreshold
        ) {
          availabilityStatus = 'low_stock';
        }

        const maxQuantity =
          !isPurchasableEntity || !inStock
            ? 0
            : availableStock === null
              ? 99
              : Math.min(99, availableStock);
        const lineTotal = roundMoney(unitPrice * item.quantity);

        if (isPurchasableEntity) {
          storeSubtotal = roundMoney(storeSubtotal + lineTotal);
          totalSubtotal = roundMoney(totalSubtotal + lineTotal);
        }
        storeItemCount += item.quantity;
        totalQuantity += item.quantity;

        const media = product.media[0];
        const imageUrl = media ? this.supabase.getPublicProductMediaUrl(media.storagePath) : null;

        const mapped: CartLineItemDto = {
          id: item.id,
          cartId: item.cartId,
          storeId: cart.store.id,
          storeName: cart.store.name,
          storeSlug: cart.store.slug,
          productId: product.id,
          productTitle: product.title,
          productSlug: product.slug,
          variantId: variant.id,
          variantTitle: variant.title,
          sku: variant.sku,
          imageUrl,
          imageAlt: media?.altText ?? product.title,
          quantity: item.quantity,
          unitPrice,
          compareAtPrice,
          lineTotal,
          currency: product.currency || cart.store.defaultCurrency,
          inStock,
          availableStock,
          maxQuantity,
          isAvailable,
          availabilityStatus,
          blockingReason,
        };

        storeItems.push(mapped);
        allItems.push(mapped);
      }

      if (storeItems.length > 0) {
        stores.push({
          cartId: cart.id,
          storeId: cart.store.id,
          storeName: cart.store.name,
          storeSlug: cart.store.slug,
          currency: cart.store.defaultCurrency,
          itemCount: storeItemCount,
          subtotal: storeSubtotal,
          items: storeItems,
        });
      }
    }

    return {
      stores,
      items: allItems,
      totalQuantity,
      subtotal: totalSubtotal,
      currency: stores[0]?.currency ?? 'INR',
      hasBlockingIssues,
      warnings,
    };
  }
}
