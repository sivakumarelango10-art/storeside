"use client";

import * as React from "react";
import {
  DEFAULT_DEMO_ADDRESSES,
  DEFAULT_DEMO_ORDERS,
  DEFAULT_DEMO_PROFILE,
} from "@/data/account";
import { CATALOG_PRODUCTS } from "@/data/catalog";
import type {
  AddressFormValues,
  CustomerProfile,
  DemoOrderRecord,
  SavedAddress,
} from "@/types/account";
import type { CategorySlug, Product } from "@/types/catalog";
import type { DemoOrderConfirmation } from "@/types/checkout";

const CART_STORAGE_KEY = "storeside_cart_v1";
const WISHLIST_STORAGE_KEY = "storeside_wishlist_v1";
const DEMO_ORDER_STORAGE_KEY = "storeside_last_demo_order_v1";
const DEMO_ORDERS_HISTORY_KEY = "storeside_demo_orders_v1";
const DEMO_PROFILE_STORAGE_KEY = "storeside_demo_profile_v1";
const DEMO_ADDRESSES_STORAGE_KEY = "storeside_demo_addresses_v1";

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
  lastDemoOrder: DemoOrderConfirmation | null;
  orderHistory: DemoOrderRecord[];
  placeDemoOrder: (order: DemoOrderConfirmation) => void;
  customerProfile: CustomerProfile;
  updateCustomerProfile: (profile: CustomerProfile) => void;
  savedAddresses: SavedAddress[];
  addSavedAddress: (address: AddressFormValues) => void;
  updateSavedAddress: (address: SavedAddress) => void;
  deleteSavedAddress: (addressId: string) => void;
  setDefaultAddress: (addressId: string) => void;
  isBagOpen: boolean;
  setIsBagOpen: (open: boolean) => void;
  statusMessage: string | null;
}

const StorefrontContext = React.createContext<StorefrontContextValue | null>(
  null
);

const EMPTY_CART: CartItem[] = [];
const EMPTY_WISHLIST: string[] = [];
const DEFAULT_ORDERS_ARRAY: DemoOrderRecord[] = [...DEFAULT_DEMO_ORDERS];
const DEFAULT_ADDRESSES_ARRAY: SavedAddress[] = [...DEFAULT_DEMO_ADDRESSES];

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

function parseStoredDemoOrder(raw: string | null): DemoOrderConfirmation | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "orderReference" in parsed &&
      "isDemoOrder" in parsed &&
      (parsed as DemoOrderConfirmation).isDemoOrder === true &&
      Array.isArray((parsed as DemoOrderConfirmation).items)
    ) {
      return parsed as DemoOrderConfirmation;
    }
    return null;
  } catch {
    return null;
  }
}

function parseStoredOrderHistory(raw: string | null): DemoOrderRecord[] {
  if (!raw) return DEFAULT_ORDERS_ARRAY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_ORDERS_ARRAY;
    return parsed.filter(
      (entry): entry is DemoOrderRecord =>
        typeof entry === "object" &&
        entry !== null &&
        "orderReference" in entry &&
        "isDemoOrder" in entry &&
        (entry as DemoOrderRecord).isDemoOrder === true &&
        Array.isArray((entry as DemoOrderRecord).items)
    );
  } catch {
    return DEFAULT_ORDERS_ARRAY;
  }
}

function parseStoredProfile(raw: string | null): CustomerProfile {
  if (!raw) return DEFAULT_DEMO_PROFILE;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "fullName" in parsed &&
      "email" in parsed &&
      "mobileNumber" in parsed
    ) {
      const p = parsed as CustomerProfile;
      return {
        fullName: String(p.fullName),
        email: String(p.email),
        mobileNumber: String(p.mobileNumber),
        preferredFulfillmentNote:
          typeof p.preferredFulfillmentNote === "string"
            ? p.preferredFulfillmentNote
            : "",
      };
    }
    return DEFAULT_DEMO_PROFILE;
  } catch {
    return DEFAULT_DEMO_PROFILE;
  }
}

function parseStoredAddresses(raw: string | null): SavedAddress[] {
  if (!raw) return DEFAULT_ADDRESSES_ARRAY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_ADDRESSES_ARRAY;
    return parsed.filter(
      (entry): entry is SavedAddress =>
        typeof entry === "object" &&
        entry !== null &&
        "id" in entry &&
        "label" in entry &&
        "pinCode" in entry
    );
  } catch {
    return DEFAULT_ADDRESSES_ARRAY;
  }
}

let cachedCartRaw: string | null | undefined;
let cachedCartSnapshot: CartItem[] = EMPTY_CART;
let cachedWishlistRaw: string | null | undefined;
let cachedWishlistSnapshot: string[] = EMPTY_WISHLIST;
let cachedOrderRaw: string | null | undefined;
let cachedOrderSnapshot: DemoOrderConfirmation | null = null;
let cachedHistoryRaw: string | null | undefined;
let cachedHistorySnapshot: DemoOrderRecord[] = DEFAULT_ORDERS_ARRAY;
let cachedProfileRaw: string | null | undefined;
let cachedProfileSnapshot: CustomerProfile = DEFAULT_DEMO_PROFILE;
let cachedAddressesRaw: string | null | undefined;
let cachedAddressesSnapshot: SavedAddress[] = DEFAULT_ADDRESSES_ARRAY;

const storeListeners = new Set<() => void>();

function emitStoreChange() {
  for (const listener of storeListeners) {
    listener();
  }
}

function subscribeExternalStore(listener: () => void): () => void {
  storeListeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (
      event.key === CART_STORAGE_KEY ||
      event.key === WISHLIST_STORAGE_KEY ||
      event.key === DEMO_ORDER_STORAGE_KEY ||
      event.key === DEMO_ORDERS_HISTORY_KEY ||
      event.key === DEMO_PROFILE_STORAGE_KEY ||
      event.key === DEMO_ADDRESSES_STORAGE_KEY
    ) {
      cachedCartRaw = undefined;
      cachedWishlistRaw = undefined;
      cachedOrderRaw = undefined;
      cachedHistoryRaw = undefined;
      cachedProfileRaw = undefined;
      cachedAddressesRaw = undefined;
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

function getDemoOrderSnapshot(): DemoOrderConfirmation | null {
  const raw = window.localStorage.getItem(DEMO_ORDER_STORAGE_KEY);
  if (raw !== cachedOrderRaw) {
    cachedOrderRaw = raw;
    cachedOrderSnapshot = parseStoredDemoOrder(raw);
  }
  return cachedOrderSnapshot;
}

function getDemoOrderServerSnapshot(): DemoOrderConfirmation | null {
  return null;
}

function getOrderHistorySnapshot(): DemoOrderRecord[] {
  const raw = window.localStorage.getItem(DEMO_ORDERS_HISTORY_KEY);
  if (raw !== cachedHistoryRaw) {
    cachedHistoryRaw = raw;
    cachedHistorySnapshot = parseStoredOrderHistory(raw);
  }
  return cachedHistorySnapshot;
}

function getOrderHistoryServerSnapshot(): DemoOrderRecord[] {
  return DEFAULT_ORDERS_ARRAY;
}

function getProfileSnapshot(): CustomerProfile {
  const raw = window.localStorage.getItem(DEMO_PROFILE_STORAGE_KEY);
  if (raw !== cachedProfileRaw) {
    cachedProfileRaw = raw;
    cachedProfileSnapshot = parseStoredProfile(raw);
  }
  return cachedProfileSnapshot;
}

function getProfileServerSnapshot(): CustomerProfile {
  return DEFAULT_DEMO_PROFILE;
}

function getAddressesSnapshot(): SavedAddress[] {
  const raw = window.localStorage.getItem(DEMO_ADDRESSES_STORAGE_KEY);
  if (raw !== cachedAddressesRaw) {
    cachedAddressesRaw = raw;
    cachedAddressesSnapshot = parseStoredAddresses(raw);
  }
  return cachedAddressesSnapshot;
}

function getAddressesServerSnapshot(): SavedAddress[] {
  return DEFAULT_ADDRESSES_ARRAY;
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

function writeDemoOrderStorage(order: DemoOrderConfirmation) {
  const raw = JSON.stringify(order);
  cachedOrderRaw = raw;
  cachedOrderSnapshot = order;
  window.localStorage.setItem(DEMO_ORDER_STORAGE_KEY, raw);

  const history = getOrderHistorySnapshot();
  const nextRecord: DemoOrderRecord = { ...order, status: "Demo Confirmed" };
  const nextHistory = [
    nextRecord,
    ...history.filter((entry) => entry.orderReference !== order.orderReference),
  ];
  const historyRaw = JSON.stringify(nextHistory);
  cachedHistoryRaw = historyRaw;
  cachedHistorySnapshot = nextHistory;
  window.localStorage.setItem(DEMO_ORDERS_HISTORY_KEY, historyRaw);

  emitStoreChange();
}

function writeProfileStorage(profile: CustomerProfile) {
  const raw = JSON.stringify(profile);
  cachedProfileRaw = raw;
  cachedProfileSnapshot = profile;
  window.localStorage.setItem(DEMO_PROFILE_STORAGE_KEY, raw);
  emitStoreChange();
}

function writeAddressesStorage(addresses: SavedAddress[]) {
  const raw = JSON.stringify(addresses);
  cachedAddressesRaw = raw;
  cachedAddressesSnapshot = addresses;
  window.localStorage.setItem(DEMO_ADDRESSES_STORAGE_KEY, raw);
  emitStoreChange();
}

function subscribeHydration(): () => void {
  return () => {};
}

/**
 * Global client-side state provider for cart, wishlist, storefront filters,
 * demo order history, and demo customer profile/addresses.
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

  const lastDemoOrder = React.useSyncExternalStore(
    subscribeExternalStore,
    getDemoOrderSnapshot,
    getDemoOrderServerSnapshot
  );

  const orderHistory = React.useSyncExternalStore(
    subscribeExternalStore,
    getOrderHistorySnapshot,
    getOrderHistoryServerSnapshot
  );

  const customerProfile = React.useSyncExternalStore(
    subscribeExternalStore,
    getProfileSnapshot,
    getProfileServerSnapshot
  );

  const savedAddresses = React.useSyncExternalStore(
    subscribeExternalStore,
    getAddressesSnapshot,
    getAddressesServerSnapshot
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

  const placeDemoOrder = React.useCallback(
    (order: DemoOrderConfirmation) => {
      writeDemoOrderStorage(order);
      writeCartStorage(EMPTY_CART);
      setIsBagOpen(false);
      announce(`Demo order ${order.orderReference} created.`);
    },
    [announce]
  );

  const updateCustomerProfile = React.useCallback(
    (profile: CustomerProfile) => {
      writeProfileStorage({
        fullName: profile.fullName.trim(),
        email: profile.email.trim(),
        mobileNumber: profile.mobileNumber.trim(),
        preferredFulfillmentNote: profile.preferredFulfillmentNote.trim(),
      });
      announce("Updated demo profile details.");
    },
    [announce]
  );

  const addSavedAddress = React.useCallback(
    (address: AddressFormValues) => {
      const current = getAddressesSnapshot();
      const id = `addr-${Date.now().toString(36)}-${Math.floor(100 + Math.random() * 900)}`;
      const makeDefault = address.isDefault || current.length === 0;
      const baseList = makeDefault
        ? current.map((item) => ({ ...item, isDefault: false }))
        : current;
      const next: SavedAddress[] = [
        ...baseList,
        {
          id,
          label: address.label.trim(),
          houseDetails: address.houseDetails.trim(),
          street: address.street.trim(),
          city: address.city.trim(),
          state: address.state.trim(),
          pinCode: address.pinCode.trim(),
          landmark: address.landmark.trim(),
          isDefault: makeDefault,
        },
      ];
      writeAddressesStorage(next);
      announce(`Added "${address.label.trim()}" to saved addresses.`);
    },
    [announce]
  );

  const updateSavedAddress = React.useCallback(
    (updated: SavedAddress) => {
      const current = getAddressesSnapshot();
      const next = current.map((item) => {
        if (item.id === updated.id) {
          return {
            ...updated,
            label: updated.label.trim(),
            houseDetails: updated.houseDetails.trim(),
            street: updated.street.trim(),
            city: updated.city.trim(),
            state: updated.state.trim(),
            pinCode: updated.pinCode.trim(),
            landmark: updated.landmark.trim(),
          };
        }
        return updated.isDefault ? { ...item, isDefault: false } : item;
      });
      writeAddressesStorage(next);
      announce(`Updated "${updated.label.trim()}" address.`);
    },
    [announce]
  );

  const deleteSavedAddress = React.useCallback(
    (addressId: string) => {
      const current = getAddressesSnapshot();
      const remaining = current.filter((item) => item.id !== addressId);
      if (remaining.length > 0 && !remaining.some((item) => item.isDefault)) {
        remaining[0] = { ...remaining[0], isDefault: true };
      }
      writeAddressesStorage(remaining);
      announce("Deleted saved address.");
    },
    [announce]
  );

  const setDefaultAddress = React.useCallback(
    (addressId: string) => {
      const current = getAddressesSnapshot();
      const next = current.map((item) => ({
        ...item,
        isDefault: item.id === addressId,
      }));
      writeAddressesStorage(next);
      announce("Updated default delivery address.");
    },
    [announce]
  );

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
      lastDemoOrder,
      orderHistory,
      placeDemoOrder,
      customerProfile,
      updateCustomerProfile,
      savedAddresses,
      addSavedAddress,
      updateSavedAddress,
      deleteSavedAddress,
      setDefaultAddress,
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
      lastDemoOrder,
      orderHistory,
      placeDemoOrder,
      customerProfile,
      updateCustomerProfile,
      savedAddresses,
      addSavedAddress,
      updateSavedAddress,
      deleteSavedAddress,
      setDefaultAddress,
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
