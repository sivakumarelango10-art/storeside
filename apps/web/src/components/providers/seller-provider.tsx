"use client";

import * as React from "react";
import { useStorefront } from "@/components/providers/storefront-provider";
import {
  getDefaultStoreSettings,
  SEED_INVENTORY_LOGS,
  SEED_SELLER_PRODUCTS,
} from "@/data/seller";
import { DEMO_STORES } from "@/data/stores";
import {
  filterOrdersForSeller,
  getCategoryLabel,
  getSellerOrderOverrideKey,
  slugifyProductName,
} from "@/lib/seller";
import type { DemoStore } from "@/types/store";
import type {
  EditableStoreSettings,
  InventoryAdjustmentRecord,
  SellerFilteredOrder,
  SellerOrderStatus,
  SellerProduct,
  SellerProductFormValues,
} from "@/types/seller";

const ACTIVE_SELLER_STORAGE_KEY = "storeside_active_seller_slug_v1";
const SELLER_PRODUCTS_STORAGE_KEY = "storeside_seller_products_v1";
const SELLER_INVENTORY_LOGS_KEY = "storeside_seller_inventory_logs_v1";
const SELLER_ORDER_STATUS_KEY = "storeside_seller_order_statuses_v1";
const SELLER_STORE_SETTINGS_KEY = "storeside_seller_store_settings_v1";
const SELLER_STORAGE_EVENT = "storeside-seller-storage-change";

const DEFAULT_SELLER_SLUG = DEMO_STORES[0]?.slug ?? "hearth-and-kiln";

const EMPTY_STATUS_OVERRIDES: Record<string, SellerOrderStatus> = {};
const EMPTY_STORE_SETTINGS_OVERRIDES: Record<string, EditableStoreSettings> = {};

const parsedStorageCache = new Map<
  string,
  { raw: string | null; parsed: unknown }
>();

function readCachedStorage<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(key);
    const cached = parsedStorageCache.get(key);
    if (cached && cached.raw === raw) {
      return cached.parsed as T;
    }
    const parsed = raw ? (JSON.parse(raw) as T) : fallback;
    parsedStorageCache.set(key, { raw, parsed });
    return parsed;
  } catch {
    return fallback;
  }
}

function writeCachedStorage<T>(key: string, value: T): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const raw = JSON.stringify(value);
    window.localStorage.setItem(key, raw);
    parsedStorageCache.set(key, { raw, parsed: value });
    window.dispatchEvent(new Event(SELLER_STORAGE_EVENT));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function subscribeSellerStorage(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  const handleStorage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith("storeside_")) {
      callback();
    }
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(SELLER_STORAGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(SELLER_STORAGE_EVENT, callback);
  };
}

function subscribeHydration(): () => void {
  return () => undefined;
}

function getHydratedClientSnapshot(): boolean {
  return true;
}

function getHydratedServerSnapshot(): boolean {
  return false;
}

function getActiveSellerSnapshot(): string {
  const stored = readCachedStorage<string>(
    ACTIVE_SELLER_STORAGE_KEY,
    DEFAULT_SELLER_SLUG,
  );
  return DEMO_STORES.some((store) => store.slug === stored)
    ? stored
    : DEFAULT_SELLER_SLUG;
}

function getActiveSellerServerSnapshot(): string {
  return DEFAULT_SELLER_SLUG;
}

function getSellerProductsSnapshot(): SellerProduct[] {
  return readCachedStorage<SellerProduct[]>(
    SELLER_PRODUCTS_STORAGE_KEY,
    SEED_SELLER_PRODUCTS,
  );
}

function getSellerProductsServerSnapshot(): SellerProduct[] {
  return SEED_SELLER_PRODUCTS;
}

function getInventoryLogsSnapshot(): InventoryAdjustmentRecord[] {
  return readCachedStorage<InventoryAdjustmentRecord[]>(
    SELLER_INVENTORY_LOGS_KEY,
    SEED_INVENTORY_LOGS,
  );
}

function getInventoryLogsServerSnapshot(): InventoryAdjustmentRecord[] {
  return SEED_INVENTORY_LOGS;
}

function getOrderStatusesSnapshot(): Record<string, SellerOrderStatus> {
  return readCachedStorage<Record<string, SellerOrderStatus>>(
    SELLER_ORDER_STATUS_KEY,
    EMPTY_STATUS_OVERRIDES,
  );
}

function getOrderStatusesServerSnapshot(): Record<string, SellerOrderStatus> {
  return EMPTY_STATUS_OVERRIDES;
}

function getStoreSettingsOverridesSnapshot(): Record<
  string,
  EditableStoreSettings
> {
  return readCachedStorage<Record<string, EditableStoreSettings>>(
    SELLER_STORE_SETTINGS_KEY,
    EMPTY_STORE_SETTINGS_OVERRIDES,
  );
}

function getStoreSettingsOverridesServerSnapshot(): Record<
  string,
  EditableStoreSettings
> {
  return EMPTY_STORE_SETTINGS_OVERRIDES;
}

interface SellerContextValue {
  isHydrated: boolean;
  activeSellerSlug: string;
  setActiveSellerSlug: (slug: string) => void;
  availableStores: readonly DemoStore[];
  activeStore: DemoStore;
  activeStoreSettings: EditableStoreSettings;
  hasCustomStoreSettings: boolean;
  allSellerProducts: SellerProduct[];
  activeStoreProducts: SellerProduct[];
  addSellerProduct: (values: SellerProductFormValues) => SellerProduct;
  updateSellerProduct: (
    productId: string,
    values: SellerProductFormValues,
  ) => SellerProduct | null;
  deleteSellerProduct: (productId: string) => void;
  adjustInventory: (
    productId: string,
    newQuantity: number,
    reason: string,
  ) => InventoryAdjustmentRecord | null;
  inventoryLogs: InventoryAdjustmentRecord[];
  activeStoreOrders: SellerFilteredOrder[];
  getSellerOrderByReference: (
    orderReference: string,
  ) => SellerFilteredOrder | null;
  updateSellerOrderStatus: (
    orderReference: string,
    status: SellerOrderStatus,
  ) => void;
  saveStoreSettings: (settings: EditableStoreSettings) => void;
  resetStoreSettings: () => void;
}

const SellerContext = React.createContext<SellerContextValue | null>(null);

export function SellerProvider({ children }: { children: React.ReactNode }) {
  const { orderHistory } = useStorefront();

  const isHydrated = React.useSyncExternalStore(
    subscribeHydration,
    getHydratedClientSnapshot,
    getHydratedServerSnapshot,
  );

  const rawActiveSellerSlug = React.useSyncExternalStore(
    subscribeSellerStorage,
    getActiveSellerSnapshot,
    getActiveSellerServerSnapshot,
  );

  const rawAllSellerProducts = React.useSyncExternalStore(
    subscribeSellerStorage,
    getSellerProductsSnapshot,
    getSellerProductsServerSnapshot,
  );

  const rawAllInventoryLogs = React.useSyncExternalStore(
    subscribeSellerStorage,
    getInventoryLogsSnapshot,
    getInventoryLogsServerSnapshot,
  );

  const rawStatusOverrides = React.useSyncExternalStore(
    subscribeSellerStorage,
    getOrderStatusesSnapshot,
    getOrderStatusesServerSnapshot,
  );

  const rawStoreSettingsOverrides = React.useSyncExternalStore(
    subscribeSellerStorage,
    getStoreSettingsOverridesSnapshot,
    getStoreSettingsOverridesServerSnapshot,
  );

  const activeSellerSlug = isHydrated
    ? rawActiveSellerSlug
    : DEFAULT_SELLER_SLUG;
  const allSellerProducts = isHydrated
    ? rawAllSellerProducts
    : SEED_SELLER_PRODUCTS;
  const allInventoryLogs = isHydrated
    ? rawAllInventoryLogs
    : SEED_INVENTORY_LOGS;
  const statusOverrides = isHydrated
    ? rawStatusOverrides
    : EMPTY_STATUS_OVERRIDES;
  const storeSettingsOverrides = isHydrated
    ? rawStoreSettingsOverrides
    : EMPTY_STORE_SETTINGS_OVERRIDES;

  const baseStore = React.useMemo(
    () =>
      DEMO_STORES.find((store) => store.slug === activeSellerSlug) ??
      DEMO_STORES[0],
    [activeSellerSlug],
  );

  const activeStoreSettings = React.useMemo(() => {
    const override = storeSettingsOverrides[baseStore.slug];
    if (override) {
      return override;
    }
    return (
      getDefaultStoreSettings(baseStore.slug) ?? {
        name: baseStore.name,
        description: baseStore.description,
        logo: baseStore.logo,
        banner: baseStore.banner,
        category: baseStore.category,
        location: baseStore.location,
        contactEmail: baseStore.contactEmail,
        ecoPledge: baseStore.ecoPledge,
        aboutIntro: baseStore.about.intro,
        aboutStory: baseStore.about.story,
        sustainabilityHighlights: [...baseStore.sustainabilityHighlights],
        shippingPolicy: baseStore.policies.shipping,
        returnsPolicy: baseStore.policies.returns,
        cancellationPolicy: baseStore.policies.cancellation,
      }
    );
  }, [baseStore, storeSettingsOverrides]);

  const activeStore: DemoStore = React.useMemo(
    () => ({
      ...baseStore,
      name: activeStoreSettings.name,
      description: activeStoreSettings.description,
      logo: activeStoreSettings.logo,
      banner: activeStoreSettings.banner,
      category: activeStoreSettings.category,
      categoryLabel: getCategoryLabel(activeStoreSettings.category),
      location: activeStoreSettings.location,
      contactEmail: activeStoreSettings.contactEmail,
      ecoPledge: activeStoreSettings.ecoPledge,
      sustainabilityHighlights: activeStoreSettings.sustainabilityHighlights,
      about: {
        ...baseStore.about,
        intro: activeStoreSettings.aboutIntro,
        story: activeStoreSettings.aboutStory,
      },
      policies: {
        shipping: activeStoreSettings.shippingPolicy,
        returns: activeStoreSettings.returnsPolicy,
        cancellation: activeStoreSettings.cancellationPolicy,
      },
    }),
    [baseStore, activeStoreSettings],
  );

  const activeStoreProducts = React.useMemo(
    () =>
      allSellerProducts
        .filter((product) => product.storeSlug === activeStore.slug)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [allSellerProducts, activeStore.slug],
  );

  const inventoryLogs = React.useMemo(
    () =>
      allInventoryLogs
        .filter((log) => log.storeSlug === activeStore.slug)
        .sort((a, b) => b.adjustedAt.localeCompare(a.adjustedAt)),
    [allInventoryLogs, activeStore.slug],
  );

  const activeStoreOrders = React.useMemo(
    () =>
      filterOrdersForSeller(
        orderHistory,
        allSellerProducts,
        activeStore.slug,
        statusOverrides,
      ),
    [orderHistory, allSellerProducts, activeStore.slug, statusOverrides],
  );

  const setActiveSellerSlug = React.useCallback((slug: string) => {
    if (DEMO_STORES.some((store) => store.slug === slug)) {
      writeCachedStorage(ACTIVE_SELLER_STORAGE_KEY, slug);
    }
  }, []);

  const addSellerProduct = React.useCallback(
    (values: SellerProductFormValues): SellerProduct => {
      const nowIso = new Date().toISOString();
      const baseSlug = slugifyProductName(values.name) || "new-product";
      const uniqueSuffix = String(Date.now()).slice(-4);
      const priceCents = Math.round(Number(values.price) * 100);
      const compareAtCents =
        values.compareAtPrice.trim().length > 0
          ? Math.round(Number(values.compareAtPrice) * 100)
          : undefined;
      const stockCount = Math.max(0, Math.round(Number(values.stockCount)));

      const newProduct: SellerProduct = {
        id: `prod-seller-${Date.now()}`,
        slug: `${baseSlug}-${uniqueSuffix}`,
        storeSlug: activeStore.slug,
        storeName: activeStore.name,
        name: values.name.trim(),
        sku: values.sku.trim().toUpperCase(),
        category: values.category,
        categoryLabel: getCategoryLabel(values.category),
        priceCents,
        compareAtCents,
        stockCount,
        status: values.status,
        shortDescription: values.shortDescription.trim(),
        description: values.description.trim(),
        materialNote:
          values.materialNote.trim() || "Small-batch sustainable craft",
        ecoBadge: values.ecoBadge.trim() || "Demo Seller Listing",
        imageSrc: values.imageSrc.trim() || "/images/product-ceramic.jpg",
        imageAlt: `${values.name.trim()} product image`,
        popularityScore: 50,
        createdAt: nowIso.slice(0, 10),
        updatedAt: nowIso,
      };

      const nextProducts = [newProduct, ...getSellerProductsSnapshot()];
      writeCachedStorage(SELLER_PRODUCTS_STORAGE_KEY, nextProducts);
      return newProduct;
    },
    [activeStore.name, activeStore.slug],
  );

  const updateSellerProduct = React.useCallback(
    (
      productId: string,
      values: SellerProductFormValues,
    ): SellerProduct | null => {
      const currentProducts = getSellerProductsSnapshot();
      const existing = currentProducts.find(
        (item) => item.id === productId && item.storeSlug === activeStore.slug,
      );
      if (!existing) {
        return null;
      }

      const priceCents = Math.round(Number(values.price) * 100);
      const compareAtCents =
        values.compareAtPrice.trim().length > 0
          ? Math.round(Number(values.compareAtPrice) * 100)
          : undefined;
      const stockCount = Math.max(0, Math.round(Number(values.stockCount)));
      const nowIso = new Date().toISOString();

      const updated: SellerProduct = {
        ...existing,
        name: values.name.trim(),
        sku: values.sku.trim().toUpperCase(),
        category: values.category,
        categoryLabel: getCategoryLabel(values.category),
        priceCents,
        compareAtCents,
        stockCount,
        status: values.status,
        shortDescription: values.shortDescription.trim(),
        description: values.description.trim(),
        materialNote: values.materialNote.trim() || existing.materialNote,
        ecoBadge: values.ecoBadge.trim() || existing.ecoBadge,
        imageSrc: values.imageSrc.trim() || existing.imageSrc,
        imageAlt: `${values.name.trim()} product image`,
        updatedAt: nowIso,
      };

      const nextProducts = currentProducts.map((item) =>
        item.id === productId ? updated : item,
      );
      writeCachedStorage(SELLER_PRODUCTS_STORAGE_KEY, nextProducts);
      return updated;
    },
    [activeStore.slug],
  );

  const deleteSellerProduct = React.useCallback(
    (productId: string) => {
      const currentProducts = getSellerProductsSnapshot();
      const nextProducts = currentProducts.filter(
        (item) =>
          !(item.id === productId && item.storeSlug === activeStore.slug),
      );
      writeCachedStorage(SELLER_PRODUCTS_STORAGE_KEY, nextProducts);
    },
    [activeStore.slug],
  );

  const adjustInventory = React.useCallback(
    (
      productId: string,
      newQuantity: number,
      reason: string,
    ): InventoryAdjustmentRecord | null => {
      const currentProducts = getSellerProductsSnapshot();
      const existing = currentProducts.find(
        (item) => item.id === productId && item.storeSlug === activeStore.slug,
      );
      if (!existing) {
        return null;
      }

      const clampedQuantity = Math.max(0, Math.round(newQuantity));
      const nowIso = new Date().toISOString();
      const delta = clampedQuantity - existing.stockCount;

      const updatedProducts = currentProducts.map((item) =>
        item.id === productId
          ? { ...item, stockCount: clampedQuantity, updatedAt: nowIso }
          : item,
      );
      writeCachedStorage(SELLER_PRODUCTS_STORAGE_KEY, updatedProducts);

      const record: InventoryAdjustmentRecord = {
        id: `inv-${Date.now()}`,
        productId: existing.id,
        productName: existing.name,
        sku: existing.sku,
        storeSlug: activeStore.slug,
        previousQuantity: existing.stockCount,
        delta,
        newQuantity: clampedQuantity,
        reason: reason.trim() || "Manual studio adjustment",
        adjustedAt: nowIso,
      };

      const nextLogs = [record, ...getInventoryLogsSnapshot()].slice(0, 40);
      writeCachedStorage(SELLER_INVENTORY_LOGS_KEY, nextLogs);
      return record;
    },
    [activeStore.slug],
  );

  const getSellerOrderByReference = React.useCallback(
    (orderReference: string): SellerFilteredOrder | null =>
      activeStoreOrders.find(
        (order) => order.orderReference === orderReference,
      ) ?? null,
    [activeStoreOrders],
  );

  const updateSellerOrderStatus = React.useCallback(
    (orderReference: string, status: SellerOrderStatus) => {
      const current = getOrderStatusesSnapshot();
      const key = getSellerOrderOverrideKey(activeStore.slug, orderReference);
      writeCachedStorage(SELLER_ORDER_STATUS_KEY, {
        ...current,
        [key]: status,
      });
    },
    [activeStore.slug],
  );

  const saveStoreSettings = React.useCallback(
    (settings: EditableStoreSettings) => {
      const currentOverrides = getStoreSettingsOverridesSnapshot();
      writeCachedStorage(SELLER_STORE_SETTINGS_KEY, {
        ...currentOverrides,
        [activeStore.slug]: settings,
      });

      // Keep product storeName aligned in demo state
      const currentProducts = getSellerProductsSnapshot();
      const nextProducts = currentProducts.map((product) =>
        product.storeSlug === activeStore.slug
          ? { ...product, storeName: settings.name.trim() }
          : product,
      );
      writeCachedStorage(SELLER_PRODUCTS_STORAGE_KEY, nextProducts);
    },
    [activeStore.slug],
  );

  const resetStoreSettings = React.useCallback(() => {
    const currentOverrides = { ...getStoreSettingsOverridesSnapshot() };
    delete currentOverrides[activeStore.slug];
    writeCachedStorage(SELLER_STORE_SETTINGS_KEY, currentOverrides);
  }, [activeStore.slug]);

  const hasCustomStoreSettings = Boolean(
    storeSettingsOverrides[activeStore.slug],
  );

  const value = React.useMemo<SellerContextValue>(
    () => ({
      isHydrated,
      activeSellerSlug,
      setActiveSellerSlug,
      availableStores: DEMO_STORES,
      activeStore,
      activeStoreSettings,
      hasCustomStoreSettings,
      allSellerProducts,
      activeStoreProducts,
      addSellerProduct,
      updateSellerProduct,
      deleteSellerProduct,
      adjustInventory,
      inventoryLogs,
      activeStoreOrders,
      getSellerOrderByReference,
      updateSellerOrderStatus,
      saveStoreSettings,
      resetStoreSettings,
    }),
    [
      isHydrated,
      activeSellerSlug,
      setActiveSellerSlug,
      activeStore,
      activeStoreSettings,
      hasCustomStoreSettings,
      allSellerProducts,
      activeStoreProducts,
      addSellerProduct,
      updateSellerProduct,
      deleteSellerProduct,
      adjustInventory,
      inventoryLogs,
      activeStoreOrders,
      getSellerOrderByReference,
      updateSellerOrderStatus,
      saveStoreSettings,
      resetStoreSettings,
    ],
  );

  return (
    <SellerContext.Provider value={value}>{children}</SellerContext.Provider>
  );
}

export function useSeller(): SellerContextValue {
  const context = React.useContext(SellerContext);
  if (!context) {
    throw new Error("useSeller must be used within a SellerProvider");
  }
  return context;
}
