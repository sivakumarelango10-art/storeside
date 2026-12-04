import type { CategorySlug } from "@/types/catalog";

export type StoreSortOption = "featured" | "name-asc" | "name-desc";

export interface StoreFilterState {
  query: string;
  category: CategorySlug;
  sortBy: StoreSortOption;
}

export interface StoreAbout {
  intro: string;
  story: string;
  highlights: readonly string[];
}

export interface StorePolicies {
  shipping: string;
  returns: string;
  cancellation: string;
}

export interface DemoStore {
  id: string;
  slug: string;
  name: string;
  handle: string;
  description: string;
  logo: string;
  logoAlt: string;
  banner: string;
  bannerAlt: string;
  category: Exclude<CategorySlug, "all">;
  categoryLabel: string;
  location: string;
  foundedYear: string;
  contactEmail: string;
  productIds: readonly string[];
  featured: boolean;
  ecoPledge: string;
  sustainabilityHighlights: readonly string[];
  about: StoreAbout;
  policies: StorePolicies;
}
