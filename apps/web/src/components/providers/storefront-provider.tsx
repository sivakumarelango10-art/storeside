"use client";

import * as React from "react";
import { useAuth } from "@/components/providers/auth-provider";
import { getApiErrorMessage } from "@/lib/api-client";
import {
  addServerCartItem,
  clearServerCart,
  getServerCart,
  mergeGuestCart,
  removeServerCartItem,
  updateServerCartItem,
} from "@/lib/api/cart";
import { majorToCents } from "@/lib/format";
import type {
  CartItemAvailabilityStatus,
  CartLineItem,
  CartStoreGroup,
  CartWarning,
  ServerCartResponse,
} from "@/types/api";
import type { CategorySlug, Product } from "@/types/catalog";

const CART_STORAGE_KEY = "storeside_cart_v2";
const WISHLIST_STORAGE_KEY = "storeside_wishlist_v2";
const FALLBACK_CART_IMAGE = "/images/product-ceramic.jpg";

export interface CartItem {
  cartItemId?: string;
  product: Product;
  quantity: number;
  availabilityStatus?: CartItemAvailabilityStatus;
  blockingReason?: string | null;
  isAvailable?: boolean;
  maxQuantity?: number;
}

/** Backward-compatible alias used by Phase 1 components. */
export type PreviewBagItem = CartItem;

interface StoredCartEntry {
  product: Product;
  quantity: number;
}

interface StorefrontContextValue {
  isHydrated: boolean;
  selectedCategory: CategorySlug;
  setSelectedCategory: (category: CategorySlug) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  wishlistIds: string[];
  wishlistProducts: Product[];
  wishlistCount: number;
  isWishlisted: (productId: string) => boolean;
  toggleWishlist: (productOrId: Product | string) => void;
  clearWishlist: () => void;
  bagItems: CartItem[];
  serverCart: ServerCartResponse | null;
  cartStores: CartStoreGroup[];
  cartLoading: boolean;
  cartError: string | null;
  cartWarnings: CartWarning[];
  hasBlockingCartIssues: boolean;
  totalBagCount: number;
  bagSubtotalCents: number;
  bagCurrency: string;
  addToBag: (product: Product, quantity?: number) => void;
  updateBagQuantity: (itemKey: string, quantity: number) => void;
  removeFromBag: (itemKey: string) => void;
  clearBag: (storeId?: string) => void;
  refreshCart: () => Promise<void>;
  isBagOpen: boolean;
  setIsBagOpen: (open: boolean) => void;
  statusMessage: string | null;
}

const StorefrontContext = React.createContext<StorefrontContextValue | null>(
  null
);

const EMPTY_CART: CartItem[] = [];
const EMPTY_WISHLIST: Product[] = [];

export function getCartItemKey(
  product: Pick<Product, "id" | "variantId">
): string {
  return product.variantId ? `${product.id}:${product.variantId}` : product.id;
}

function isValidStoredProduct(value: unknown): value is Product {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<Product>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.slug === "string" &&
    typeof candidate.name === "string" &&
    typeof candidate.priceCents === "number" &&
    typeof candidate.stockCount === "number" &&
    typeof candidate.imageSrc === "string"
  );
}

function parseStoredCart(raw: string | null): CartItem[] {
  if (!raw) return EMPTY_CART;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_CART;
    const items: CartItem[] = [];
    for (const entry of parsed) {
      if (
        typeof entry === "object" &&
        entry !== null &&
        "product" in entry &&
        "quantity" in entry &&
        isValidStoredProduct((entry as StoredCartEntry).product) &&
        typeof (entry as StoredCartEntry).quantity === "number"
      ) {
        const { product, quantity } = entry as StoredCartEntry;
        if (product.stockCount > 0 && quantity > 0) {
          items.push({
            product,
            quantity: Math.min(Math.trunc(quantity), product.stockCount),
            availabilityStatus:
              product.stockCount <= 5 ? "low_stock" : "in_stock",
            blockingReason: null,
            isAvailable: true,
            maxQuantity: product.stockCount,
          });
        }
      }
    }
    return items;
  } catch {
    return EMPTY_CART;
  }
}

function parseStoredWishlist(raw: string | null): Product[] {
  if (!raw) return EMPTY_WISHLIST;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_WISHLIST;
    return parsed.filter(isValidStoredProduct);
  } catch {
    return EMPTY_WISHLIST;
  }
}

let cachedCartRaw: string | null | undefined;
let cachedCartSnapshot: CartItem[] = EMPTY_CART;
let cachedWishlistRaw: string | null | undefined;
let cachedWishlistSnapshot: Product[] = EMPTY_WISHLIST;

const storeListeners = new Set<() => void>();

function emitStoreChange() {
  for (const listener of storeListeners) {
    listener();
  }
}

function subscribeExternalStore(listener: () => void): () => void {
  storeListeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === CART_STORAGE_KEY || event.key === WISHLIST_STORAGE_KEY) {
      cachedCartRaw = undefined;
      cachedWishlistRaw = undefined;
      emitStoreChange();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    storeListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getCartSnapshot(): CartItem[] {
  const raw = window.localStorage.getItem(CART_STORAGE_KEY);
  if (raw !== cachedCartRaw) {
    cachedCartRaw = raw;
    cachedCartSnapshot = parseStoredCart(raw);
  }
  return cachedCartSnapshot;
}

function getCartServerSnapshot(): CartItem[] {
  return EMPTY_CART;
}

function getWishlistSnapshot(): Product[] {
  const raw = window.localStorage.getItem(WISHLIST_STORAGE_KEY);
  if (raw !== cachedWishlistRaw) {
    cachedWishlistRaw = raw;
    cachedWishlistSnapshot = parseStoredWishlist(raw);
  }
  return cachedWishlistSnapshot;
}

function getWishlistServerSnapshot(): Product[] {
  return EMPTY_WISHLIST;
}

function writeCartStorage(items: CartItem[]) {
  const serialized: StoredCartEntry[] = items.map((item) => ({
    product: item.product,
    quantity: item.quantity,
  }));
  const raw = JSON.stringify(serialized);
  cachedCartRaw = raw;
  cachedCartSnapshot = items;
  window.localStorage.setItem(CART_STORAGE_KEY, raw);
  emitStoreChange();
}

function writeWishlistStorage(products: Product[]) {
  const raw = JSON.stringify(products);
  cachedWishlistRaw = raw;
  cachedWishlistSnapshot = products;
  window.localStorage.setItem(WISHLIST_STORAGE_KEY, raw);
  emitStoreChange();
}

function subscribeHydration(): () => void {
  return () => {};
}

function mapServerLineItemToCartItem(line: CartLineItem): CartItem {
  const priceCents = majorToCents(line.unitPrice);
  const compareAtCents =
    line.compareAtPrice !== null && line.compareAtPrice !== undefined
      ? majorToCents(line.compareAtPrice)
      : undefined;
  const stockCount = !line.isAvailable
    ? 0
    : line.availableStock === null
      ? 99
      : Math.max(0, line.availableStock);

  const product: Product = {
    id: line.productId,
    slug: line.productSlug,
    name: line.productTitle,
    category: "all",
    categoryLabel: line.variantTitle,
    storeId: line.storeId,
    storeSlug: line.storeSlug,
    storeName: line.storeName,
    storeHandle: `@${line.storeSlug}`,
    storeLocation: "Independent Storefront",
    storeEcoPledge: "Direct StoreSide fulfillment",
    priceCents,
    compareAtCents,
    currency: line.currency,
    rating: "Verified",
    reviewCount: 0,
    popularityScore: 0,
    createdAt: "",
    ecoBadge: "StoreSide Verified",
    materialNote: line.sku,
    shortDescription: `${line.productTitle} (${line.variantTitle})`,
    description: `${line.productTitle} — ${line.variantTitle}`,
    sustainabilityHighlights: [],
    specs: [],
    stockCount,
    inStock: line.inStock,
    availableStock: line.availableStock,
    defaultVariantId: line.variantId,
    variantId: line.variantId,
    variantTitle: line.variantTitle,
    sku: line.sku,
    imageSrc: line.imageUrl ?? FALLBACK_CART_IMAGE,
    imageAlt: line.imageAlt ?? line.productTitle,
    gallery: [
      {
        src: line.imageUrl ?? FALLBACK_CART_IMAGE,
        alt: line.imageAlt ?? line.productTitle,
      },
    ],
  };

  return {
    cartItemId: line.id,
    product,
    quantity: line.quantity,
    availabilityStatus: line.availabilityStatus,
    blockingReason: line.blockingReason,
    isAvailable: line.isAvailable,
    maxQuantity: line.maxQuantity,
  };
}

/**
 * Global state provider for cart (server-persisted for signed-in users, guest localStorage
 * with automatic merge on login), wishlist, and storefront filters.
 */
export function StorefrontProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isAuthenticated, profile, getAccessToken } = useAuth();

  const isHydrated = React.useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false
  );

  const guestBagItems = React.useSyncExternalStore(
    subscribeExternalStore,
    getCartSnapshot,
    getCartServerSnapshot
  );

  const wishlistProducts = React.useSyncExternalStore(
    subscribeExternalStore,
    getWishlistSnapshot,
    getWishlistServerSnapshot
  );

  const [serverCart, setServerCart] = React.useState<ServerCartResponse | null>(
    null
  );
  const [cartLoading, setCartLoading] = React.useState(false);
  const [cartError, setCartError] = React.useState<string | null>(null);
  const [cartWarnings, setCartWarnings] = React.useState<CartWarning[]>([]);

  const [selectedCategory, setSelectedCategory] =
    React.useState<CategorySlug>("all");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [isBagOpen, setIsBagOpen] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);

  const mergedForUserRef = React.useRef<string | null>(null);
  const announceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const announce = React.useCallback((message: string) => {
    setStatusMessage(message);
    if (announceTimerRef.current) {
      clearTimeout(announceTimerRef.current);
    }
    announceTimerRef.current = setTimeout(() => {
      setStatusMessage(null);
    }, 3500);
  }, []);

  React.useEffect(() => {
    return () => {
      if (announceTimerRef.current) {
        clearTimeout(announceTimerRef.current);
      }
    };
  }, []);

  const refreshCart = React.useCallback(async () => {
    if (!isAuthenticated) {
      setServerCart(null);
      setCartError(null);
      setCartWarnings([]);
      return;
    }

    const token = await getAccessToken();
    if (!token) return;

    setCartLoading(true);
    setCartError(null);
    try {
      const next = await getServerCart(token);
      setServerCart(next);
      if (next.warnings.length > 0) {
        setCartWarnings(next.warnings);
      }
    } catch (error) {
      setCartError(getApiErrorMessage(error));
    } finally {
      setCartLoading(false);
    }
  }, [getAccessToken, isAuthenticated]);

  React.useEffect(() => {
    if (!isHydrated) return;

    if (!isAuthenticated || !profile?.id) {
      mergedForUserRef.current = null;
      void Promise.resolve().then(() => {
        setServerCart(null);
        setCartError(null);
        setCartWarnings([]);
        setCartLoading(false);
      });
      return;
    }

    const userId = profile.id;
    let active = true;
    const controller = new AbortController();

    void Promise.resolve().then(async () => {
      if (!active) return;
      const token = await getAccessToken();
      if (!active || !token) return;

      setCartLoading(true);
      setCartError(null);

      try {
        const localGuest = getCartSnapshot();
        const mergeCandidates = localGuest
          .filter((item) => Boolean(item.product.variantId ?? item.product.defaultVariantId))
          .map((item) => ({
            variantId: (item.product.variantId ?? item.product.defaultVariantId)!,
            quantity: item.quantity,
            expectedUnitPrice: item.product.priceCents / 100,
          }));

        let nextCart: ServerCartResponse;
        if (mergeCandidates.length > 0 && mergedForUserRef.current !== userId) {
          nextCart = await mergeGuestCart(token, mergeCandidates);
          writeCartStorage(EMPTY_CART);
          mergedForUserRef.current = userId;
          setCartWarnings(nextCart.warnings);
        } else {
          mergedForUserRef.current = userId;
          nextCart = await getServerCart(token, controller.signal);
          if (localGuest.length > 0 && mergeCandidates.length === 0) {
            writeCartStorage(EMPTY_CART);
          }
        }

        if (!active) return;
        setServerCart(nextCart);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setCartError(getApiErrorMessage(error));
        }
      } finally {
        if (active) {
          setCartLoading(false);
        }
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [isHydrated, isAuthenticated, profile?.id, getAccessToken]);

  const bagItems = React.useMemo<CartItem[]>(() => {
    if (isAuthenticated && serverCart) {
      return serverCart.items.map(mapServerLineItemToCartItem);
    }
    return guestBagItems;
  }, [isAuthenticated, serverCart, guestBagItems]);

  const cartStores = React.useMemo<CartStoreGroup[]>(() => {
    if (isAuthenticated && serverCart) {
      return serverCart.stores;
    }

    const groups = new Map<string, CartStoreGroup>();
    for (const item of guestBagItems) {
      const sId = item.product.storeId ?? item.product.storeSlug ?? "store";
      const sName = item.product.storeName;
      const sSlug = item.product.storeSlug ?? "store";
      const currency = item.product.currency ?? "INR";
      const unitPrice = item.product.priceCents / 100;
      const lineTotal = Math.round(unitPrice * item.quantity * 100) / 100;

      const mappedLine: CartLineItem = {
        id: getCartItemKey(item.product),
        cartId: sId,
        storeId: sId,
        storeName: sName,
        storeSlug: sSlug,
        productId: item.product.id,
        productTitle: item.product.name,
        productSlug: item.product.slug,
        variantId: item.product.variantId ?? item.product.defaultVariantId ?? item.product.id,
        variantTitle: item.product.variantTitle ?? "Standard",
        sku: item.product.sku ?? "",
        imageUrl: item.product.imageSrc,
        imageAlt: item.product.imageAlt,
        quantity: item.quantity,
        unitPrice,
        compareAtPrice: item.product.compareAtCents
          ? item.product.compareAtCents / 100
          : null,
        lineTotal,
        currency,
        inStock: item.product.stockCount > 0,
        availableStock: item.product.availableStock ?? item.product.stockCount,
        maxQuantity: item.product.stockCount,
        isAvailable: item.product.stockCount > 0,
        availabilityStatus: item.product.stockCount <= 5 ? "low_stock" : "in_stock",
        blockingReason: null,
      };

      const existing = groups.get(sId);
      if (existing) {
        existing.items.push(mappedLine);
        existing.itemCount += item.quantity;
        existing.subtotal = Math.round((existing.subtotal + lineTotal) * 100) / 100;
      } else {
        groups.set(sId, {
          cartId: sId,
          storeId: sId,
          storeName: sName,
          storeSlug: sSlug,
          currency,
          itemCount: item.quantity,
          subtotal: lineTotal,
          items: [mappedLine],
        });
      }
    }
    return Array.from(groups.values());
  }, [isAuthenticated, serverCart, guestBagItems]);

  const wishlistIds = React.useMemo(
    () => wishlistProducts.map((p) => p.id),
    [wishlistProducts]
  );

  const isWishlisted = React.useCallback(
    (productId: string) => wishlistIds.includes(productId),
    [wishlistIds]
  );

  const toggleWishlist = React.useCallback(
    (productOrId: Product | string) => {
      const targetId =
        typeof productOrId === "string" ? productOrId : productOrId.id;
      const current = getWishlistSnapshot();
      const existing = current.find((item) => item.id === targetId);
      if (existing) {
        writeWishlistStorage(current.filter((item) => item.id !== targetId));
        announce(`Removed "${existing.name}" from wishlist.`);
        return;
      }

      if (typeof productOrId === "string") {
        return;
      }

      writeWishlistStorage([...current, productOrId]);
      announce(`Saved "${productOrId.name}" to wishlist.`);
    },
    [announce]
  );

  const clearWishlist = React.useCallback(() => {
    writeWishlistStorage(EMPTY_WISHLIST);
    announce("Cleared saved wishlist.");
  }, [announce]);

  const addToBag = React.useCallback(
    (product: Product, quantity = 1) => {
      if (product.stockCount <= 0) {
        announce(`"${product.name}" is currently out of stock.`);
        return;
      }

      const safeQuantity = Math.max(1, Math.trunc(quantity));
      const targetVariantId = product.variantId ?? product.defaultVariantId;

      if (isAuthenticated && targetVariantId) {
        void (async () => {
          const token = await getAccessToken();
          if (!token) return;
          setCartError(null);
          try {
            const next = await addServerCartItem(
              token,
              targetVariantId,
              safeQuantity
            );
            setServerCart(next);
            announce(`Added ${safeQuantity} × "${product.name}" to your cart.`);
          } catch (error) {
            const msg = getApiErrorMessage(error);
            setCartError(msg);
            announce(msg);
          }
        })();
        return;
      }

      if (isAuthenticated && !targetVariantId) {
        announce(`"${product.name}" does not have a selectable variant.`);
        return;
      }

      const targetKey = getCartItemKey(product);
      const current = getCartSnapshot();
      const existing = current.find(
        (item) => getCartItemKey(item.product) === targetKey
      );
      let hitLimit = false;
      let next: CartItem[];

      if (existing) {
        const nextQuantity = Math.min(
          existing.quantity + safeQuantity,
          product.stockCount
        );
        hitLimit = nextQuantity === existing.quantity;
        next = current.map((item) =>
          getCartItemKey(item.product) === targetKey
            ? { ...item, product, quantity: nextQuantity }
            : item
        );
      } else {
        next = [
          ...current,
          { product, quantity: Math.min(safeQuantity, product.stockCount) },
        ];
      }

      writeCartStorage(next);
      announce(
        hitLimit
          ? `Maximum available stock (${product.stockCount}) already in cart.`
          : `Added ${safeQuantity} × "${product.name}" to your cart.`
      );
    },
    [announce, getAccessToken, isAuthenticated]
  );

  const updateBagQuantity = React.useCallback(
    (itemKeyOrId: string, quantity: number) => {
      const safeQuantity = Math.trunc(quantity);

      if (isAuthenticated && serverCart) {
        const target = bagItems.find(
          (item) =>
            item.cartItemId === itemKeyOrId ||
            getCartItemKey(item.product) === itemKeyOrId ||
            item.product.id === itemKeyOrId
        );
        if (!target?.cartItemId) return;

        void (async () => {
          const token = await getAccessToken();
          if (!token) return;
          setCartError(null);
          try {
            const next =
              safeQuantity <= 0
                ? await removeServerCartItem(token, target.cartItemId!)
                : await updateServerCartItem(token, target.cartItemId!, safeQuantity);
            setServerCart(next);
            if (safeQuantity <= 0) {
              announce("Removed item from your cart.");
            }
          } catch (error) {
            const msg = getApiErrorMessage(error);
            setCartError(msg);
            announce(msg);
          }
        })();
        return;
      }

      const current = getCartSnapshot();
      const matchesItem = (item: CartItem) =>
        getCartItemKey(item.product) === itemKeyOrId ||
        item.product.id === itemKeyOrId;

      if (safeQuantity <= 0) {
        writeCartStorage(current.filter((item) => !matchesItem(item)));
        announce("Removed item from your cart.");
        return;
      }

      const next = current.map((item) => {
        if (!matchesItem(item)) return item;
        return {
          ...item,
          quantity: Math.min(safeQuantity, item.product.stockCount),
        };
      });
      writeCartStorage(next);
    },
    [announce, bagItems, getAccessToken, isAuthenticated, serverCart]
  );

  const removeFromBag = React.useCallback(
    (itemKeyOrId: string) => {
      if (isAuthenticated && serverCart) {
        const target = bagItems.find(
          (item) =>
            item.cartItemId === itemKeyOrId ||
            getCartItemKey(item.product) === itemKeyOrId ||
            item.product.id === itemKeyOrId
        );
        if (!target?.cartItemId) return;

        void (async () => {
          const token = await getAccessToken();
          if (!token) return;
          setCartError(null);
          try {
            const next = await removeServerCartItem(token, target.cartItemId!);
            setServerCart(next);
            announce("Removed item from your cart.");
          } catch (error) {
            const msg = getApiErrorMessage(error);
            setCartError(msg);
            announce(msg);
          }
        })();
        return;
      }

      const current = getCartSnapshot();
      writeCartStorage(
        current.filter(
          (item) =>
            getCartItemKey(item.product) !== itemKeyOrId &&
            item.product.id !== itemKeyOrId
        )
      );
      announce("Removed item from your cart.");
    },
    [announce, bagItems, getAccessToken, isAuthenticated, serverCart]
  );

  const clearBag = React.useCallback(
    (storeId?: string) => {
      if (isAuthenticated && serverCart) {
        void (async () => {
          const token = await getAccessToken();
          if (!token) return;
          setCartError(null);
          try {
            const next = await clearServerCart(token, storeId);
            setServerCart(next);
            announce("Cleared your shopping cart.");
          } catch (error) {
            const msg = getApiErrorMessage(error);
            setCartError(msg);
            announce(msg);
          }
        })();
        return;
      }

      if (storeId) {
        const current = getCartSnapshot();
        writeCartStorage(
          current.filter((item) => (item.product.storeId ?? "") !== storeId)
        );
      } else {
        writeCartStorage(EMPTY_CART);
      }
      announce("Cleared your shopping cart.");
    },
    [announce, getAccessToken, isAuthenticated, serverCart]
  );

  const totalBagCount = React.useMemo(
    () =>
      isAuthenticated && serverCart
        ? serverCart.totalQuantity
        : bagItems.reduce((sum, item) => sum + item.quantity, 0),
    [bagItems, isAuthenticated, serverCart]
  );

  const bagSubtotalCents = React.useMemo(
    () =>
      isAuthenticated && serverCart
        ? majorToCents(serverCart.subtotal)
        : bagItems.reduce(
            (sum, item) => sum + item.product.priceCents * item.quantity,
            0
          ),
    [bagItems, isAuthenticated, serverCart]
  );

  const bagCurrency = React.useMemo(
    () =>
      isAuthenticated && serverCart
        ? serverCart.currency
        : (bagItems[0]?.product.currency ?? "INR"),
    [bagItems, isAuthenticated, serverCart]
  );

  const hasBlockingCartIssues = Boolean(
    isAuthenticated && serverCart?.hasBlockingIssues
  );

  const value = React.useMemo<StorefrontContextValue>(
    () => ({
      isHydrated,
      selectedCategory,
      setSelectedCategory,
      searchQuery,
      setSearchQuery,
      wishlistIds,
      wishlistProducts,
      wishlistCount: wishlistProducts.length,
      isWishlisted,
      toggleWishlist,
      clearWishlist,
      bagItems,
      serverCart,
      cartStores,
      cartLoading,
      cartError,
      cartWarnings,
      hasBlockingCartIssues,
      totalBagCount,
      bagSubtotalCents,
      bagCurrency,
      addToBag,
      updateBagQuantity,
      removeFromBag,
      clearBag,
      refreshCart,
      isBagOpen,
      setIsBagOpen,
      statusMessage,
    }),
    [
      isHydrated,
      selectedCategory,
      searchQuery,
      wishlistIds,
      wishlistProducts,
      isWishlisted,
      toggleWishlist,
      clearWishlist,
      bagItems,
      serverCart,
      cartStores,
      cartLoading,
      cartError,
      cartWarnings,
      hasBlockingCartIssues,
      totalBagCount,
      bagSubtotalCents,
      bagCurrency,
      addToBag,
      updateBagQuantity,
      removeFromBag,
      clearBag,
      refreshCart,
      isBagOpen,
      statusMessage,
    ]
  );

  return (
    <StorefrontContext.Provider value={value}>
      {children}
      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 bottom-4 z-50 rounded-full border border-[#cfe0d4] bg-pine px-4 py-2.5 text-xs font-medium text-white shadow-lg"
        >
          {statusMessage}
        </div>
      ) : null}
    </StorefrontContext.Provider>
  );
}

export function useStorefront(): StorefrontContextValue {
  const ctx = React.useContext(StorefrontContext);
  if (!ctx) {
    throw new Error("useStorefront must be used within StorefrontProvider");
  }
  return ctx;
}
