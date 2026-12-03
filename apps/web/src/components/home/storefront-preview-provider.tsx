"use client";

import * as React from "react";
import type { CategorySlug, DemoProduct } from "@/data/homepage";

export interface PreviewBagItem {
  product: DemoProduct;
  quantity: number;
}

interface StorefrontPreviewContextValue {
  selectedCategory: CategorySlug;
  setSelectedCategory: (category: CategorySlug) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  wishlistIds: string[];
  toggleWishlist: (productId: string) => void;
  bagItems: PreviewBagItem[];
  totalBagCount: number;
  addToBag: (product: DemoProduct) => void;
  removeFromBag: (productId: string) => void;
  clearBag: () => void;
  isBagOpen: boolean;
  setIsBagOpen: (open: boolean) => void;
  statusMessage: string | null;
}

const StorefrontPreviewContext =
  React.createContext<StorefrontPreviewContextValue | null>(null);

/**
 * Coordinates interactive prototype preview state (category filtering, wishlist,
 * and local demo bag preview) across homepage client islands without fake API calls.
 */
export function StorefrontPreviewProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [selectedCategory, setSelectedCategory] =
    React.useState<CategorySlug>("all");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [wishlistIds, setWishlistIds] = React.useState<string[]>([]);
  const [bagItems, setBagItems] = React.useState<PreviewBagItem[]>([]);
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

  const toggleWishlist = React.useCallback(
    (productId: string) => {
      setWishlistIds((prev) => {
        const exists = prev.includes(productId);
        announce(
          exists
            ? "Removed item from saved favorites."
            : "Saved item to favorites preview."
        );
        return exists
          ? prev.filter((id) => id !== productId)
          : [...prev, productId];
      });
    },
    [announce]
  );

  const addToBag = React.useCallback(
    (product: DemoProduct) => {
      setBagItems((prev) => {
        const existing = prev.find((item) => item.product.id === product.id);
        if (existing) {
          return prev.map((item) =>
            item.product.id === product.id
              ? { ...item, quantity: item.quantity + 1 }
              : item
          );
        }
        return [...prev, { product, quantity: 1 }];
      });
      announce(`Added "${product.name}" to preview bag.`);
    },
    [announce]
  );

  const removeFromBag = React.useCallback((productId: string) => {
    setBagItems((prev) => prev.filter((item) => item.product.id !== productId));
  }, []);

  const clearBag = React.useCallback(() => {
    setBagItems([]);
    announce("Cleared preview bag.");
  }, [announce]);

  const totalBagCount = React.useMemo(
    () => bagItems.reduce((sum, item) => sum + item.quantity, 0),
    [bagItems]
  );

  const value = React.useMemo<StorefrontPreviewContextValue>(
    () => ({
      selectedCategory,
      setSelectedCategory,
      searchQuery,
      setSearchQuery,
      wishlistIds,
      toggleWishlist,
      bagItems,
      totalBagCount,
      addToBag,
      removeFromBag,
      clearBag,
      isBagOpen,
      setIsBagOpen,
      statusMessage,
    }),
    [
      selectedCategory,
      searchQuery,
      wishlistIds,
      toggleWishlist,
      bagItems,
      totalBagCount,
      addToBag,
      removeFromBag,
      clearBag,
      isBagOpen,
      statusMessage,
    ]
  );

  return (
    <StorefrontPreviewContext.Provider value={value}>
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
    </StorefrontPreviewContext.Provider>
  );
}

export function useStorefrontPreview(): StorefrontPreviewContextValue {
  const ctx = React.useContext(StorefrontPreviewContext);
  if (!ctx) {
    throw new Error(
      "useStorefrontPreview must be used within StorefrontPreviewProvider"
    );
  }
  return ctx;
}
