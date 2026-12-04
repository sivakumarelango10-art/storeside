"use client";

import * as React from "react";
import { useStorefront } from "@/components/providers/storefront-provider";
import {
  DEFAULT_PLATFORM_SETTINGS,
  SEED_ADMIN_ACTIVITY_LOGS,
  SEED_ADMIN_CATEGORIES,
} from "@/data/admin";
import {
  buildAdminCustomers,
  buildAdminProducts,
  buildAdminSellers,
  computePlatformOverview,
  getCategoryProductCounts,
  mergeCrossSellerOrders,
} from "@/lib/admin";
import type {
  AdminActivityEvent,
  AdminActivityEventType,
  AdminCategoryFormValues,
  AdminCategoryItem,
  AdminCrossSellerOrder,
  AdminCustomerRecord,
  AdminModerationHistoryEntry,
  AdminModerationStatus,
  AdminProductView,
  AdminSellerRecord,
  AdminSellerStatus,
  PlatformOverviewSummary,
  PlatformSettings,
} from "@/types/admin";

const ADMIN_SELLER_STATUSES_KEY = "storeside_admin_seller_statuses_v1";
const ADMIN_PRODUCT_MODERATION_KEY = "storeside_admin_product_moderation_v1";
const ADMIN_MODERATION_HISTORY_KEY = "storeside_admin_moderation_history_v1";
const ADMIN_CATEGORIES_KEY = "storeside_admin_categories_v1";
const ADMIN_ACTIVITY_LOGS_KEY = "storeside_admin_activity_logs_v1";
const ADMIN_PLATFORM_SETTINGS_KEY = "storeside_admin_platform_settings_v1";
const ADMIN_STORAGE_EVENT = "storeside-admin-storage-change";

const EMPTY_SELLER_STATUSES: Record<string, AdminSellerStatus> = {};
const EMPTY_MODERATION_MAP: Record<
  string,
  { status: AdminModerationStatus; note: string }
> = {};
const EMPTY_MODERATION_HISTORY: AdminModerationHistoryEntry[] = [];

const parsedCache = new Map<string, { raw: string | null; parsed: unknown }>();

function readAdminStorage<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(key);
    const cached = parsedCache.get(key);
    if (cached && cached.raw === raw) {
      return cached.parsed as T;
    }
    const parsed = raw ? (JSON.parse(raw) as T) : fallback;
    parsedCache.set(key, { raw, parsed });
    return parsed;
  } catch {
    return fallback;
  }
}

function writeAdminStorage<T>(key: string, value: T): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const raw = JSON.stringify(value);
    window.localStorage.setItem(key, raw);
    parsedCache.set(key, { raw, parsed: value });
    window.dispatchEvent(new Event(ADMIN_STORAGE_EVENT));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function subscribeAdminStorage(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  const handleStorage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith("storeside_")) {
      callback();
    }
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(ADMIN_STORAGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(ADMIN_STORAGE_EVENT, callback);
  };
}

function subscribeHydration(): () => void {
  return () => undefined;
}

const getHydratedClient = () => true;
const getHydratedServer = () => false;

const getSellerStatusesClient = () =>
  readAdminStorage<Record<string, AdminSellerStatus>>(
    ADMIN_SELLER_STATUSES_KEY,
    EMPTY_SELLER_STATUSES,
  );
const getSellerStatusesServer = () => EMPTY_SELLER_STATUSES;

const getModerationMapClient = () =>
  readAdminStorage<
    Record<string, { status: AdminModerationStatus; note: string }>
  >(ADMIN_PRODUCT_MODERATION_KEY, EMPTY_MODERATION_MAP);
const getModerationMapServer = () => EMPTY_MODERATION_MAP;

const getModerationHistoryClient = () =>
  readAdminStorage<AdminModerationHistoryEntry[]>(
    ADMIN_MODERATION_HISTORY_KEY,
    EMPTY_MODERATION_HISTORY,
  );
const getModerationHistoryServer = () => EMPTY_MODERATION_HISTORY;

const getCategoriesClient = () =>
  readAdminStorage<AdminCategoryItem[]>(
    ADMIN_CATEGORIES_KEY,
    SEED_ADMIN_CATEGORIES,
  );
const getCategoriesServer = () => SEED_ADMIN_CATEGORIES;

const getActivityLogsClient = () =>
  readAdminStorage<AdminActivityEvent[]>(
    ADMIN_ACTIVITY_LOGS_KEY,
    SEED_ADMIN_ACTIVITY_LOGS,
  );
const getActivityLogsServer = () => SEED_ADMIN_ACTIVITY_LOGS;

const getPlatformSettingsClient = () =>
  readAdminStorage<PlatformSettings>(
    ADMIN_PLATFORM_SETTINGS_KEY,
    DEFAULT_PLATFORM_SETTINGS,
  );
const getPlatformSettingsServer = () => DEFAULT_PLATFORM_SETTINGS;

interface AdminContextValue {
  isHydrated: boolean;
  globalSearchQuery: string;
  setGlobalSearchQuery: (q: string) => void;
  sellers: AdminSellerRecord[];
  customers: AdminCustomerRecord[];
  products: AdminProductView[];
  crossSellerOrders: AdminCrossSellerOrder[];
  overview: PlatformOverviewSummary;
  moderationHistory: AdminModerationHistoryEntry[];
  categories: AdminCategoryItem[];
  categoryProductCounts: Record<string, number>;
  activityLogs: AdminActivityEvent[];
  platformSettings: PlatformSettings;
  setSellerDemoStatus: (
    storeSlug: string,
    storeName: string,
    status: AdminSellerStatus,
  ) => void;
  moderateProduct: (
    productId: string,
    productName: string,
    status: AdminModerationStatus,
    reason: string,
  ) => void;
  clearModerationHistory: () => void;
  addCategory: (values: AdminCategoryFormValues) => AdminCategoryItem;
  updateCategory: (id: string, values: AdminCategoryFormValues) => void;
  deleteCategory: (id: string) => void;
  savePlatformSettings: (next: PlatformSettings) => void;
  resetPlatformSettings: () => void;
}

const AdminContext = React.createContext<AdminContextValue | null>(null);

export function AdminProvider({ children }: { children: React.ReactNode }) {
  const { orderHistory, customerProfile, savedAddresses } = useStorefront();
  const [globalSearchQuery, setGlobalSearchQuery] = React.useState("");

  const isHydrated = React.useSyncExternalStore(
    subscribeHydration,
    getHydratedClient,
    getHydratedServer,
  );

  const rawSellerStatuses = React.useSyncExternalStore(
    subscribeAdminStorage,
    getSellerStatusesClient,
    getSellerStatusesServer,
  );
  const rawModerationMap = React.useSyncExternalStore(
    subscribeAdminStorage,
    getModerationMapClient,
    getModerationMapServer,
  );
  const rawModerationHistory = React.useSyncExternalStore(
    subscribeAdminStorage,
    getModerationHistoryClient,
    getModerationHistoryServer,
  );
  const rawCategories = React.useSyncExternalStore(
    subscribeAdminStorage,
    getCategoriesClient,
    getCategoriesServer,
  );
  const rawActivityLogs = React.useSyncExternalStore(
    subscribeAdminStorage,
    getActivityLogsClient,
    getActivityLogsServer,
  );
  const rawPlatformSettings = React.useSyncExternalStore(
    subscribeAdminStorage,
    getPlatformSettingsClient,
    getPlatformSettingsServer,
  );

  const sellerStatuses = isHydrated
    ? rawSellerStatuses
    : EMPTY_SELLER_STATUSES;
  const moderationMap = isHydrated ? rawModerationMap : EMPTY_MODERATION_MAP;
  const moderationHistory = isHydrated
    ? rawModerationHistory
    : EMPTY_MODERATION_HISTORY;
  const categories = isHydrated ? rawCategories : SEED_ADMIN_CATEGORIES;
  const activityLogs = isHydrated ? rawActivityLogs : SEED_ADMIN_ACTIVITY_LOGS;
  const platformSettings = isHydrated
    ? rawPlatformSettings
    : DEFAULT_PLATFORM_SETTINGS;

  const crossSellerOrders = React.useMemo(
    () => mergeCrossSellerOrders(orderHistory),
    [orderHistory],
  );

  const sellers = React.useMemo(
    () => buildAdminSellers(sellerStatuses, crossSellerOrders),
    [sellerStatuses, crossSellerOrders],
  );

  const customers = React.useMemo(
    () =>
      buildAdminCustomers(customerProfile, savedAddresses, crossSellerOrders),
    [customerProfile, savedAddresses, crossSellerOrders],
  );

  const products = React.useMemo(
    () => buildAdminProducts(moderationMap),
    [moderationMap],
  );

  const overview = React.useMemo(
    () => computePlatformOverview(sellers, customers, products, crossSellerOrders),
    [sellers, customers, products, crossSellerOrders],
  );

  const categoryProductCounts = React.useMemo(
    () => getCategoryProductCounts(categories),
    [categories],
  );

  const appendActivityLog = React.useCallback(
    (
      eventType: AdminActivityEventType,
      description: string,
      entityLabel: string,
      entityType: AdminActivityEvent["entityType"],
    ) => {
      const nextEntry: AdminActivityEvent = {
        id: `act-${Date.now()}`,
        eventType,
        description,
        timestamp: new Date().toISOString(),
        entityLabel,
        entityType,
      };
      const current = getActivityLogsClient();
      writeAdminStorage(ADMIN_ACTIVITY_LOGS_KEY, [nextEntry, ...current].slice(0, 60));
    },
    [],
  );

  const setSellerDemoStatus = React.useCallback(
    (storeSlug: string, storeName: string, status: AdminSellerStatus) => {
      const current = getSellerStatusesClient();
      writeAdminStorage(ADMIN_SELLER_STATUSES_KEY, {
        ...current,
        [storeSlug]: status,
      });
      appendActivityLog(
        "Store Settings Updated",
        `Demo seller status for ${storeName} set to "${status}" (frontend demo only).`,
        storeName,
        "Seller",
      );
    },
    [appendActivityLog],
  );

  const moderateProduct = React.useCallback(
    (
      productId: string,
      productName: string,
      status: AdminModerationStatus,
      reason: string,
    ) => {
      const currentMap = getModerationMapClient();
      writeAdminStorage(ADMIN_PRODUCT_MODERATION_KEY, {
        ...currentMap,
        [productId]: { status, note: reason },
      });

      const entry: AdminModerationHistoryEntry = {
        id: `mod-${Date.now()}`,
        productId,
        productName,
        action: status,
        reason: reason.trim() || `Marked as ${status}`,
        timestamp: new Date().toISOString(),
      };
      const currentHistory = getModerationHistoryClient();
      writeAdminStorage(ADMIN_MODERATION_HISTORY_KEY, [
        entry,
        ...currentHistory,
      ].slice(0, 50));

      appendActivityLog(
        "Demo Moderation Action",
        `Product "${productName}" marked "${status}" (${entry.reason}).`,
        productName,
        "Product",
      );
    },
    [appendActivityLog],
  );

  const clearModerationHistory = React.useCallback(() => {
    writeAdminStorage(ADMIN_MODERATION_HISTORY_KEY, EMPTY_MODERATION_HISTORY);
    writeAdminStorage(ADMIN_PRODUCT_MODERATION_KEY, EMPTY_MODERATION_MAP);
    appendActivityLog(
      "Demo Moderation Action",
      "Cleared demo product moderation overrides and moderation history.",
      "Catalog Moderation",
      "Product",
    );
  }, [appendActivityLog]);

  const addCategory = React.useCallback(
    (values: AdminCategoryFormValues): AdminCategoryItem => {
      const created: AdminCategoryItem = {
        id: `cat-${Date.now()}`,
        slug: values.slug.trim().toLowerCase(),
        name: values.name.trim(),
        description: values.description.trim(),
        status: values.status,
        isBuiltIn: false,
      };
      const current = getCategoriesClient();
      writeAdminStorage(ADMIN_CATEGORIES_KEY, [created, ...current]);
      appendActivityLog(
        "Category Updated",
        `Added demo category "${created.name}" (${created.slug}).`,
        created.name,
        "Category",
      );
      return created;
    },
    [appendActivityLog],
  );

  const updateCategory = React.useCallback(
    (id: string, values: AdminCategoryFormValues) => {
      const current = getCategoriesClient();
      const next = current.map((cat) =>
        cat.id === id
          ? {
              ...cat,
              name: values.name.trim(),
              slug: cat.isBuiltIn ? cat.slug : values.slug.trim().toLowerCase(),
              description: values.description.trim(),
              status: values.status,
            }
          : cat,
      );
      writeAdminStorage(ADMIN_CATEGORIES_KEY, next);
      appendActivityLog(
        "Category Updated",
        `Updated demo category "${values.name.trim()}".`,
        values.name.trim(),
        "Category",
      );
    },
    [appendActivityLog],
  );

  const deleteCategory = React.useCallback(
    (id: string) => {
      const current = getCategoriesClient();
      const target = current.find((cat) => cat.id === id);
      if (!target || target.isBuiltIn) {
        return;
      }
      writeAdminStorage(
        ADMIN_CATEGORIES_KEY,
        current.filter((cat) => cat.id !== id),
      );
      appendActivityLog(
        "Category Updated",
        `Deleted custom demo category "${target.name}".`,
        target.name,
        "Category",
      );
    },
    [appendActivityLog],
  );

  const savePlatformSettings = React.useCallback(
    (next: PlatformSettings) => {
      writeAdminStorage(ADMIN_PLATFORM_SETTINGS_KEY, next);
      appendActivityLog(
        "Platform Settings Updated",
        `Saved platform configuration for "${next.platformName}".`,
        next.platformName,
        "Platform",
      );
    },
    [appendActivityLog],
  );

  const resetPlatformSettings = React.useCallback(() => {
    writeAdminStorage(ADMIN_PLATFORM_SETTINGS_KEY, DEFAULT_PLATFORM_SETTINGS);
    appendActivityLog(
      "Platform Settings Updated",
      "Restored default demo platform settings.",
      DEFAULT_PLATFORM_SETTINGS.platformName,
      "Platform",
    );
  }, [appendActivityLog]);

  const value = React.useMemo<AdminContextValue>(
    () => ({
      isHydrated,
      globalSearchQuery,
      setGlobalSearchQuery,
      sellers,
      customers,
      products,
      crossSellerOrders,
      overview,
      moderationHistory,
      categories,
      categoryProductCounts,
      activityLogs,
      platformSettings,
      setSellerDemoStatus,
      moderateProduct,
      clearModerationHistory,
      addCategory,
      updateCategory,
      deleteCategory,
      savePlatformSettings,
      resetPlatformSettings,
    }),
    [
      isHydrated,
      globalSearchQuery,
      sellers,
      customers,
      products,
      crossSellerOrders,
      overview,
      moderationHistory,
      categories,
      categoryProductCounts,
      activityLogs,
      platformSettings,
      setSellerDemoStatus,
      moderateProduct,
      clearModerationHistory,
      addCategory,
      updateCategory,
      deleteCategory,
      savePlatformSettings,
      resetPlatformSettings,
    ],
  );

  return (
    <AdminContext.Provider value={value}>{children}</AdminContext.Provider>
  );
}

export function useAdmin(): AdminContextValue {
  const ctx = React.useContext(AdminContext);
  if (!ctx) {
    throw new Error("useAdmin must be used within an AdminProvider");
  }
  return ctx;
}
