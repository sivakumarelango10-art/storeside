"use client";

import * as React from "react";
import { CATALOG_PRODUCTS } from "@/data/catalog";
import type { CategorySlug, Product } from "@/types/catalog";

const CART_STORAGE_KEY = "storeside_cart_v1";
const WISHLIST_STORAGE_KEY = "storeside_wishlist_v1";

export interface CartItem {
  product: Product;
  quantity: number;
}

/** Backward-compatible alias used by Phase 1 components. */
export type PreviewBagItem = CartItem;

interface StoredCartEntry {
  productId: string;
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
  toggleWishlist: (productId: string) => void;
  clearWishlist: () => void;
  bagItems: CartItem[];
  totalBagCount: number;
  bagSubtotalCents: number;
  addToBag: (product: Product, quantity?: number) => void;
  updateBagQuantity: (productId: string, quantity: number) => void;
  removeFromBag: (productId: string) => void;
  clearBag: () => void;
  isBagOpen: boolean;
  setIsBagOpen: (open: boolean) => void;
  statusMessage: string | null;
}

const StorefrontContext = React.createContext<StorefrontContextValue | null>(
  null
);

const EMPTY_CART: CartItem[] = [];
const EMPTY_WISHLIST: string[] = [];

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
        "productId" in entry &&
        "quantity" in entry &&
        typeof (entry as StoredCartEntry).productId === "string" &&
        typeof (entry as StoredCartEntry).quantity === "number"
      ) {
        const { productId, quantity } = entry as StoredCartEntry;
        const product = CATALOG_PRODUCTS.find((p) => p.id === productId);
        if (product && product.stockCount > 0 && quantity > 0) {
          items.push({
            product,
            quantity: Math.min(Math.trunc(quantity), product.stockCount),
          });
        }
      }
    }
    return items;
  } catch {
    return EMPTY_CART;
  }
}

function parseStoredWishlist(raw: string | null): string[] {
  if (!raw) return EMPTY_WISHLIST;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_WISHLIST;
    const validIds = new Set(CATALOG_PRODUCTS.map((p) => p.id));
    return parsed.filter(
      (id): id is string => typeof id === "string" && validIds.has(id)
    );
  } catch {
    return EMPTY_WISHLIST;
  }
}

let cachedCartRaw: string | null | undefined;
let cachedCartSnapshot: CartItem[] = EMPTY_CART;
let cachedWishlistRaw: string | null | undefined;
let cachedWishlistSnapshot: string[] = EMPTY_WISHLIST;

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

function getWishlistSnapshot(): string[] {
  const raw = window.localStorage.getItem(WISHLIST_STORAGE_KEY);
  if (raw !== cachedWishlistRaw) {
    cachedWishlistRaw = raw;
    cachedWishlistSnapshot = parseStoredWishlist(raw);
  }
  return cachedWishlistSnapshot;
}

function getWishlistServerSnapshot(): string[] {
  return EMPTY_WISHLIST;
}

function writeCartStorage(items: CartItem[]) {
  const serialized: StoredCartEntry[] = items.map((item) => ({
    productId: item.product.id,
    quantity: item.quantity,
  }));
  const raw = JSON.stringify(serialized);
  cachedCartRaw = raw;
  cachedCartSnapshot = items;
  window.localStorage.setItem(CART_STORAGE_KEY, raw);
  emitStoreChange();
}

function writeWishlistStorage(ids: string[]) {
  const raw = JSON.stringify(ids);
  cachedWishlistRaw = raw;
  cachedWishlistSnapshot = ids;
  window.localStorage.setItem(WISHLIST_STORAGE_KEY, raw);
  emitStoreChange();
}

function subscribeHydration(): () => void {
  return () => {};
}

/**
 * Global client-side state provider for cart, wishlist, and storefront filters.
 * Uses React useSyncExternalStore over localStorage for hydration-safe persistence.
 */
export function StorefrontProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const isHydrated = React.useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false
  );

  const bagItems = React.useSyncExternalStore(
    subscribeExternalStore,
    getCartSnapshot,
    getCartServerSnapshot
  );

  const wishlistIds = React.useSyncExternalStore(
    subscribeExternalStore,
    getWishlistSnapshot,
    getWishlistServerSnapshot
  );

  const [selectedCategory, setSelectedCategory] =
    React.useState<CategorySlug>("all");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [isBagOpen, setIsBagOpen] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);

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
    }, 3200);
  }, []);

  React.useEffect(() => {
    return () => {
      if (announceTimerRef.current) {
        clearTimeout(announceTimerRef.current);
      }
    };
  }, []);

  const isWishlisted = React.useCallback(
    (productId: string) => wishlistIds.includes(productId),
    [wishlistIds]
  );

  const toggleWishlist = React.useCallback(
    (productId: string) => {
      const product = CATALOG_PRODUCTS.find((item) => item.id === productId);
      const current = getWishlistSnapshot();
      const exists = current.includes(productId);
      const next = exists
        ? current.filter((id) => id !== productId)
        : [...current, productId];
      writeWishlistStorage(next);
      announce(
        exists
          ? `Removed "${product?.name ?? "item"}" from wishlist.`
          : `Saved "${product?.name ?? "item"}" to wishlist.`
      );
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
      const current = getCartSnapshot();
      const existing = current.find((item) => item.product.id === product.id);
      let hitLimit = false;
      let next: CartItem[];

      if (existing) {
        const nextQuantity = Math.min(
          existing.quantity + safeQuantity,
          product.stockCount
        );
        hitLimit = nextQuantity === existing.quantity;
        next = current.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: nextQuantity }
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
    [announce]
  );

  const updateBagQuantity = React.useCallback(
    (productId: string, quantity: number) => {
      const safeQuantity = Math.trunc(quantity);
      const current = getCartSnapshot();

      if (safeQuantity <= 0) {
        writeCartStorage(
          current.filter((item) => item.product.id !== productId)
        );
        announce("Removed item from your cart.");
        return;
      }

      const next = current.map((item) => {
        if (item.product.id !== productId) return item;
        return {
          ...item,
          quantity: Math.min(safeQuantity, item.product.stockCount),
        };
      });
      writeCartStorage(next);
    },
    [announce]
  );

  const removeFromBag = React.useCallback(
    (productId: string) => {
      const current = getCartSnapshot();
      writeCartStorage(current.filter((item) => item.product.id !== productId));
      announce("Removed item from your cart.");
    },
    [announce]
  );

  const clearBag = React.useCallback(() => {
    writeCartStorage(EMPTY_CART);
    announce("Cleared your shopping cart.");
  }, [announce]);

  const wishlistProducts = React.useMemo(
    () =>
      wishlistIds
        .map((id) => CATALOG_PRODUCTS.find((item) => item.id === id))
        .filter((item): item is Product => Boolean(item)),
    [wishlistIds]
  );

  const totalBagCount = React.useMemo(
    () => bagItems.reduce((sum, item) => sum + item.quantity, 0),
    [bagItems]
  );

  const bagSubtotalCents = React.useMemo(
    () =>
      bagItems.reduce(
        (sum, item) => sum + item.product.priceCents * item.quantity,
        0
      ),
    [bagItems]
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
      wishlistCount: wishlistIds.length,
      isWishlisted,
      toggleWishlist,
      clearWishlist,
      bagItems,
      totalBagCount,
      bagSubtotalCents,
      addToBag,
      updateBagQuantity,
      removeFromBag,
      clearBag,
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
      totalBagCount,
      bagSubtotalCents,
      addToBag,
      updateBagQuantity,
      removeFromBag,
      clearBag,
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
