import { majorToCents } from "@/lib/format";
import type {
  PublicCategorySummary,
  StorefrontProductDetail,
  StorefrontProductSummary,
} from "@/types/api";
import type { Product, ProductSpec, ProductVariantView } from "@/types/catalog";

const FALLBACK_PRODUCT_IMAGE = "/images/product-ceramic.jpg";

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function asSpecsArray(value: unknown): ProductSpec[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is { label: string; value: string } =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as { label?: unknown }).label === "string" &&
        typeof (item as { value?: unknown }).value === "string"
    )
    .map((item) => ({ label: item.label, value: item.value }));
}

function resolveStockCount(inStock: boolean, availableStock: number | null): number {
  if (!inStock) return 0;
  if (availableStock === null) return 99;
  return Math.max(0, availableStock);
}

/**
 * Maps a Phase 2 public `StorefrontProductSummary` DTO to the StoreSide `Product` view model.
 */
export function mapStorefrontSummaryToProduct(
  dto: StorefrontProductSummary
): Product {
  const primaryCategory = dto.categories[0];
  const priceCents = majorToCents(dto.basePrice);
  const compareAtCents =
    dto.compareAtPrice !== null && dto.compareAtPrice !== undefined
      ? majorToCents(dto.compareAtPrice)
      : undefined;
  const stockCount = resolveStockCount(dto.inStock, dto.availableStock);

  const imageSrc = dto.primaryImage?.url ?? FALLBACK_PRODUCT_IMAGE;
  const imageAlt = dto.primaryImage?.altText ?? dto.title;

  return {
    id: dto.id,
    slug: dto.slug,
    name: dto.title,
    category: primaryCategory?.slug ?? "all",
    categoryLabel: primaryCategory?.name ?? "Independent Goods",
    storeId: dto.store.id,
    storeSlug: dto.store.slug,
    storeName: dto.store.name,
    storeHandle: `@${dto.store.slug}`,
    storeLocation: "Independent Storefront",
    storeEcoPledge: "Direct StoreSide fulfillment",
    priceCents,
    compareAtCents,
    currency: dto.currency,
    rating: "Verified",
    reviewCount: 0,
    popularityScore: 0,
    createdAt: dto.createdAt,
    ecoBadge: "StoreSide Verified",
    materialNote: primaryCategory?.name ?? "Small-batch craft",
    shortDescription:
      dto.description?.slice(0, 140) ??
      `Crafted by ${dto.store.name} on StoreSide.`,
    description:
      dto.description ?? `Offered directly by ${dto.store.name} on StoreSide.`,
    sustainabilityHighlights: [
      `Fulfilled directly by ${dto.store.name}`,
      "Verified independent StoreSide merchant listing",
    ],
    specs: [],
    stockCount,
    inStock: dto.inStock,
    availableStock: dto.availableStock,
    defaultVariantId: dto.defaultVariantId,
    variantId: dto.defaultVariantId ?? undefined,
    imageSrc,
    imageAlt,
    gallery: [{ src: imageSrc, alt: imageAlt }],
  };
}

/**
 * Maps a Phase 2 `StorefrontProductDetail` DTO (with variants, media, metadata) to `Product`.
 */
export function mapStorefrontDetailToProduct(
  dto: StorefrontProductDetail
): Product {
  const base = mapStorefrontSummaryToProduct(dto);
  const metadata = dto.metadata ?? {};

  const ecoBadge =
    typeof metadata["ecoBadge"] === "string" && metadata["ecoBadge"].trim()
      ? metadata["ecoBadge"].trim()
      : base.ecoBadge;
  const materialNote =
    typeof metadata["materialNote"] === "string" &&
    metadata["materialNote"].trim()
      ? metadata["materialNote"].trim()
      : base.materialNote;
  const storeLocation =
    typeof metadata["storeLocation"] === "string" &&
    metadata["storeLocation"].trim()
      ? metadata["storeLocation"].trim()
      : base.storeLocation;
  const storeEcoPledge =
    typeof metadata["storeEcoPledge"] === "string" &&
    metadata["storeEcoPledge"].trim()
      ? metadata["storeEcoPledge"].trim()
      : base.storeEcoPledge;

  const metaHighlights = asStringArray(metadata["sustainabilityHighlights"]);
  const specs = asSpecsArray(metadata["specs"]);

  const variants: ProductVariantView[] = dto.variants.map((v) => ({
    id: v.id,
    title: v.title,
    sku: v.sku,
    priceCents: majorToCents(v.price),
    compareAtCents:
      v.compareAtPrice !== null && v.compareAtPrice !== undefined
        ? majorToCents(v.compareAtPrice)
        : undefined,
    options: v.options,
    isDefault: v.isDefault,
    availableStock: v.availableStock,
    inStock: v.inStock,
  }));

  const defaultVariant =
    variants.find((v) => v.isDefault) ?? variants[0] ?? null;

  const gallery =
    dto.media.length > 0
      ? dto.media.map((m) => ({
          src: m.url,
          alt: m.altText ?? dto.title,
        }))
      : base.gallery;

  return {
    ...base,
    ecoBadge,
    materialNote,
    storeLocation,
    storeEcoPledge,
    sustainabilityHighlights:
      metaHighlights.length > 0 ? metaHighlights : base.sustainabilityHighlights,
    specs,
    variants,
    variantId: defaultVariant?.id ?? base.defaultVariantId ?? undefined,
    variantTitle: defaultVariant?.title,
    priceCents: defaultVariant?.priceCents ?? base.priceCents,
    compareAtCents: defaultVariant?.compareAtCents ?? base.compareAtCents,
    stockCount: defaultVariant
      ? resolveStockCount(defaultVariant.inStock, defaultVariant.availableStock)
      : base.stockCount,
    imageSrc: gallery[0]?.src ?? base.imageSrc,
    imageAlt: gallery[0]?.alt ?? base.imageAlt,
    gallery,
  };
}

/**
 * Flattens hierarchical storefront categories into deduplicated slug options.
 */
export function flattenCategoriesBySlug(
  categories: readonly PublicCategorySummary[]
): PublicCategorySummary[] {
  const flat: PublicCategorySummary[] = [];
  const visit = (nodes: readonly PublicCategorySummary[]) => {
    for (const node of nodes) {
      flat.push(node);
      if (node.children && node.children.length > 0) {
        visit(node.children);
      }
    }
  };
  visit(categories);
  return flat;
}
