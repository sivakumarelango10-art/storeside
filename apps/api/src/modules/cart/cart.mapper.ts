import { CartStatus, Prisma, ProductStatus } from '@prisma/client';
import { formatRequiredMoney } from '../catalog/catalog.utils';
import {
  StorefrontCartItemResponseDto,
  StorefrontCartResponseDto,
} from './dto/storefront-cart.dto';

export const CART_ITEM_WITH_VARIANT_INCLUDE = {
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      variant: {
        include: {
          product: {
            select: {
              id: true,
              title: true,
              slug: true,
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
      },
    },
  },
} satisfies Prisma.CartInclude;

export type CartWithItemsRecord = Prisma.CartGetPayload<{
  include: typeof CART_ITEM_WITH_VARIANT_INCLUDE;
}>;

export type CartItemWithVariantRecord = CartWithItemsRecord['items'][number];

export interface EvaluatedCartPriceChange {
  variantId: string;
  productTitle: string;
  variantTitle: string;
  sku: string;
  previousPrice: string;
  currentPrice: string;
}

export interface EvaluatedCartState {
  dto: StorefrontCartResponseDto;
  subtotalDecimal: Prisma.Decimal;
  priceChanges: EvaluatedCartPriceChange[];
}

export function isProductTrackingRequired(metadata: Prisma.JsonValue | null | undefined): boolean {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return false;
  }
  return (metadata as Record<string, unknown>).trackInventory === true;
}

export function computeLiveAvailableStock(inventoryItem: {
  onHand: number;
  reserved: number;
}): number {
  return Math.max(0, inventoryItem.onHand - inventoryItem.reserved);
}

/**
 * Maps a Cart with nested variants & inventory into a live server-calculated CartResponseDto
 * and detects price drift or unavailable stock without JS float arithmetic.
 */
export function evaluateCartState(
  cart: CartWithItemsRecord,
  options: { exposeSessionToken?: boolean } = {},
): EvaluatedCartState {
  let subtotalDecimal = new Prisma.Decimal(0);
  let totalQuantity = 0;
  let hasPriceChanges = false;
  let hasUnavailableItems = false;
  const priceChanges: EvaluatedCartPriceChange[] = [];

  const items: StorefrontCartItemResponseDto[] = cart.items.map((item) => {
    const variant = item.variant;
    const product = variant.product;
    const productDeleted = product.deletedAt !== null;
    const productActive = product.status === ProductStatus.active && !productDeleted;
    const variantActive = variant.isActive;

    const currentUnitPrice = formatRequiredMoney(variant.price);
    const unitPriceSnapshot =
      item.unitPriceSnapshot !== null ? formatRequiredMoney(item.unitPriceSnapshot) : null;
    const priceChanged = unitPriceSnapshot !== null && unitPriceSnapshot !== currentUnitPrice;
    const lineTotalDecimal = new Prisma.Decimal(variant.price).mul(item.quantity);

    let trackInventory = false;
    let availableQuantity: number | null = null;
    let isAvailable = true;
    let unavailableReason: string | null = null;

    if (!productActive || !variantActive) {
      isAvailable = false;
      unavailableReason = productDeleted
        ? 'PRODUCT_DELETED'
        : !productActive
          ? 'PRODUCT_UNAVAILABLE'
          : 'VARIANT_INACTIVE';
    } else if (!variant.inventoryItem) {
      if (isProductTrackingRequired(product.metadata)) {
        trackInventory = true;
        availableQuantity = 0;
        isAvailable = false;
        unavailableReason = 'INVENTORY_NOT_INITIALIZED';
      } else {
        trackInventory = false;
        availableQuantity = null;
        isAvailable = true;
      }
    } else if (!variant.inventoryItem.trackInventory) {
      trackInventory = false;
      availableQuantity = null;
      isAvailable = true;
    } else {
      trackInventory = true;
      availableQuantity = computeLiveAvailableStock(variant.inventoryItem);
      if (availableQuantity < item.quantity) {
        isAvailable = false;
        unavailableReason = 'INSUFFICIENT_STOCK';
      }
    }

    if (priceChanged && unitPriceSnapshot !== null) {
      hasPriceChanges = true;
      priceChanges.push({
        variantId: variant.id,
        productTitle: product.title,
        variantTitle: variant.title,
        sku: variant.sku,
        previousPrice: unitPriceSnapshot,
        currentPrice: currentUnitPrice,
      });
    }

    if (!isAvailable) {
      hasUnavailableItems = true;
    }

    subtotalDecimal = subtotalDecimal.plus(lineTotalDecimal);
    totalQuantity += item.quantity;

    return {
      id: item.id,
      variantId: item.variantId,
      productId: variant.productId,
      productTitle: product.title,
      productSlug: product.slug,
      variantTitle: variant.title,
      sku: variant.sku,
      quantity: item.quantity,
      unitPriceSnapshot,
      currentUnitPrice,
      priceChanged,
      lineTotal: lineTotalDecimal.toFixed(2),
      trackInventory,
      availableQuantity,
      isAvailable,
      unavailableReason,
    };
  });

  const canCheckout = cart.status === CartStatus.active && items.length > 0 && !hasUnavailableItems;

  return {
    dto: {
      id: cart.id,
      storeId: cart.storeId,
      customerId: cart.customerId,
      sessionToken:
        options.exposeSessionToken && !cart.customerId ? (cart.sessionToken ?? null) : null,
      currency: cart.currency,
      status: cart.status,
      items,
      itemCount: items.length,
      totalQuantity,
      subtotal: subtotalDecimal.toFixed(2),
      hasPriceChanges,
      hasUnavailableItems,
      canCheckout,
      expiresAt: cart.expiresAt ? cart.expiresAt.toISOString() : null,
      createdAt: cart.createdAt.toISOString(),
      updatedAt: cart.updatedAt.toISOString(),
    },
    subtotalDecimal,
    priceChanges,
  };
}
