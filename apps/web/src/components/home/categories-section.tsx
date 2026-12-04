"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, FolderTree, RotateCcw } from "lucide-react";
import { getApiErrorMessage } from "@/lib/api-client";
import { listStorefrontCategories } from "@/lib/api/catalog";
import { flattenCategoriesBySlug } from "@/lib/catalog-mapper";
import type { PublicCategorySummary } from "@/types/api";
import { SectionHeading } from "@/components/home/section-heading";
import { CategoryJumpTrigger } from "@/components/home/category-jump-trigger";
import { Button } from "@/components/ui/button";

/** Popular shopping categories section backed by GET /api/v1/storefront/categories. */
export function CategoriesSection() {
  const [categories, setCategories] = React.useState<PublicCategorySummary[]>(
    []
  );
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    const controller = new AbortController();

    void Promise.resolve()
      .then(async () => {
        if (!active) return;
        setLoading(true);
        setErrorMessage(null);
        const tree = await listStorefrontCategories({}, controller.signal);
        if (!active) return;
        setCategories(flattenCategoriesBySlug(tree));
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getApiErrorMessage(error));
          setCategories([]);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadKey]);

  return (
    <section
      id="categories"
      aria-labelledby="categories-heading"
      className="bg-white py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <SectionHeading
            headingId="categories-heading"
            eyebrow="Popular Categories"
            title="Shop by craft and material"
            description="Every department connects you directly with independent studios working with low-impact, long-lasting materials."
          />
          <Link
            href="/products"
            className="text-sm font-semibold text-pine underline decoration-pine/30 underline-offset-4 transition-colors hover:text-pine-hover"
          >
            View all products
          </Link>
        </div>

        {loading ? (
          <div
            role="status"
            aria-label="Loading storefront categories"
            className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"
          >
            {[1, 2, 3].map((slot) => (
              <div
                key={slot}
                className="h-28 animate-pulse rounded-2xl border border-linen bg-surface"
              />
            ))}
          </div>
        ) : errorMessage ? (
          <div
            role="alert"
            className="mt-10 flex flex-col items-center justify-center rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-6 py-10 text-center"
          >
            <AlertCircle
              className="h-7 w-7 text-[#9a4633]"
              aria-hidden="true"
            />
            <h3 className="mt-2.5 font-display text-lg font-semibold text-ink">
              Unable to load categories
            </h3>
            <p className="mt-1 max-w-md text-xs text-ink-secondary">
              {errorMessage}
            </p>
            <Button
              variant="primary"
              size="sm"
              className="mt-4"
              onClick={() => setReloadKey((k) => k + 1)}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry Categories
            </Button>
          </div>
        ) : categories.length === 0 ? (
          <div className="mt-10 flex flex-col items-center justify-center rounded-2xl border border-dashed border-linen bg-surface/65 px-6 py-12 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-sage text-pine">
              <FolderTree className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-3 font-display text-lg font-semibold text-ink">
              No active categories published yet
            </h3>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-secondary">
              Categories appear automatically as independent stores organize and publish their catalogs.
            </p>
          </div>
        ) : (
          <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {categories.slice(0, 6).map((category) => (
              <article
                key={category.id}
                className="group flex items-center gap-4 rounded-2xl border border-linen bg-surface/65 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#cfc7b8] hover:bg-surface hover:shadow-sm"
              >
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-surface-sage text-pine">
                  <FolderTree className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                    {category.productCount}{" "}
                    {category.productCount === 1 ? "item" : "items"}
                  </p>
                  <h3 className="mt-1 font-display text-lg font-semibold text-ink">
                    <Link
                      href={`/products?category=${encodeURIComponent(category.slug)}`}
                      className="transition-colors hover:text-pine"
                    >
                      {category.name}
                    </Link>
                  </h3>
                  {category.description ? (
                    <p className="mt-0.5 truncate text-xs leading-relaxed text-ink-secondary">
                      {category.description}
                    </p>
                  ) : null}
                  <CategoryJumpTrigger
                    categoryId={category.slug}
                    categoryName={category.name}
                  />
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
