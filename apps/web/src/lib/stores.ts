import type { DemoStore, StoreFilterState } from "@/types/store";

export const DEFAULT_STORE_FILTERS: StoreFilterState = {
  query: "",
  category: "all",
  sortBy: "featured",
};

/** Filter and sort demo seller stores by search query, category, and sort preference. */
export function filterAndSortStores(
  stores: readonly DemoStore[],
  filters: StoreFilterState
): DemoStore[] {
  const normalizedQuery = filters.query.trim().toLowerCase();

  const filtered = stores.filter((store) => {
    if (filters.category !== "all" && store.category !== filters.category) {
      return false;
    }

    if (!normalizedQuery) {
      return true;
    }

    return (
      store.name.toLowerCase().includes(normalizedQuery) ||
      store.description.toLowerCase().includes(normalizedQuery) ||
      store.location.toLowerCase().includes(normalizedQuery) ||
      store.categoryLabel.toLowerCase().includes(normalizedQuery) ||
      store.ecoPledge.toLowerCase().includes(normalizedQuery)
    );
  });

  return [...filtered].sort((a, b) => {
    switch (filters.sortBy) {
      case "name-asc":
        return a.name.localeCompare(b.name);
      case "name-desc":
        return b.name.localeCompare(a.name);
      case "featured":
      default:
        if (a.featured !== b.featured) {
          return a.featured ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
    }
  });
}
