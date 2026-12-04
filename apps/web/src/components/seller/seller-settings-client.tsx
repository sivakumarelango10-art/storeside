"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { CheckCircle2, ExternalLink, RotateCcw, Save } from "lucide-react";
import { useSeller } from "@/components/providers/seller-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  SELLER_CATEGORY_OPTIONS,
  SELLER_IMAGE_PRESETS,
} from "@/data/seller";
import { validateStoreSettingsForm } from "@/lib/seller";
import type {
  EditableStoreSettings,
  SellerProductCategory,
  StoreSettingsFormErrors,
} from "@/types/seller";

function StoreSettingsEditor({
  storeSlug,
  initialSettings,
  hasCustomSettings,
  onSave,
  onReset,
}: {
  storeSlug: string;
  initialSettings: EditableStoreSettings;
  hasCustomSettings: boolean;
  onSave: (next: EditableStoreSettings) => void;
  onReset: () => void;
}) {
  const [values, setValues] =
    React.useState<EditableStoreSettings>(initialSettings);
  const [highlightsInput, setHighlightsInput] = React.useState<string>(
    initialSettings.sustainabilityHighlights.join("\n"),
  );
  const [errors, setErrors] = React.useState<StoreSettingsFormErrors>({});
  const [savedNotice, setSavedNotice] = React.useState<string | null>(null);

  const handleFieldChange = <K extends keyof EditableStoreSettings>(
    field: K,
    nextValue: EditableStoreSettings[K],
  ) => {
    setValues((prev) => ({ ...prev, [field]: nextValue }));
    if (field in errors) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    setSavedNotice(null);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedHighlights = highlightsInput
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    const payload: EditableStoreSettings = {
      ...values,
      sustainabilityHighlights:
        parsedHighlights.length > 0
          ? parsedHighlights
          : initialSettings.sustainabilityHighlights,
    };

    const validationErrors = validateStoreSettingsForm(payload);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    onSave(payload);
    setSavedNotice(
      "Store profile and policy settings saved to this browser's demo workspace.",
    );
  };

  const handleCancel = () => {
    setValues(initialSettings);
    setHighlightsInput(initialSettings.sustainabilityHighlights.join("\n"));
    setErrors({});
    setSavedNotice(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-linen bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-pine">
            Storefront Configuration
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-ink">
            {values.name || "Store"} Settings
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Update store identity, media previews, sustainability story, and
            policies locally.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Badge variant="neutral">Demo-Only Settings</Badge>
          <Link
            href={`/store/${storeSlug}`}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-linen bg-surface px-4 text-xs font-medium text-ink transition-colors hover:bg-surface-muted sm:text-sm"
          >
            <span>Preview Storefront</span>
            <ExternalLink className="h-3.5 w-3.5 text-pine" />
          </Link>
        </div>
      </div>

      {savedNotice && (
        <div className="flex items-center gap-2 rounded-2xl border border-linen bg-surface-sage/80 px-4 py-3 text-sm font-medium text-pine">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        {/* Identity & Media */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section className="space-y-4 rounded-3xl border border-linen bg-white p-6 shadow-xs lg:col-span-2">
            <h2 className="font-display text-lg font-semibold text-ink">
              Store Identity &amp; Contact
            </h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="store-name"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
                >
                  Store Name *
                </label>
                <Input
                  id="store-name"
                  value={values.name}
                  onChange={(e) => handleFieldChange("name", e.target.value)}
                  aria-invalid={Boolean(errors.name)}
                />
                {errors.name && (
                  <p className="mt-1 text-xs text-amber-warm">{errors.name}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="store-category"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
                >
                  Primary Category
                </label>
                <select
                  id="store-category"
                  value={values.category}
                  onChange={(e) =>
                    handleFieldChange(
                      "category",
                      e.target.value as SellerProductCategory,
                    )
                  }
                  className="h-11 w-full rounded-xl border border-linen bg-white px-3.5 text-sm text-ink focus:border-pine focus:outline-none"
                >
                  {SELLER_CATEGORY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="store-location"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
                >
                  Studio Location *
                </label>
                <Input
                  id="store-location"
                  value={values.location}
                  onChange={(e) =>
                    handleFieldChange("location", e.target.value)
                  }
                  aria-invalid={Boolean(errors.location)}
                />
                {errors.location && (
                  <p className="mt-1 text-xs text-amber-warm">
                    {errors.location}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="store-email"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
                >
                  Contact Email *
                </label>
                <Input
                  id="store-email"
                  type="email"
                  value={values.contactEmail}
                  onChange={(e) =>
                    handleFieldChange("contactEmail", e.target.value)
                  }
                  aria-invalid={Boolean(errors.contactEmail)}
                />
                {errors.contactEmail && (
                  <p className="mt-1 text-xs text-amber-warm">
                    {errors.contactEmail}
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="store-eco-pledge"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
                >
                  Eco Pledge *
                </label>
                <Input
                  id="store-eco-pledge"
                  value={values.ecoPledge}
                  onChange={(e) =>
                    handleFieldChange("ecoPledge", e.target.value)
                  }
                  aria-invalid={Boolean(errors.ecoPledge)}
                />
                {errors.ecoPledge && (
                  <p className="mt-1 text-xs text-amber-warm">
                    {errors.ecoPledge}
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="store-description"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
                >
                  Short Storefront Description *
                </label>
                <textarea
                  id="store-description"
                  rows={3}
                  value={values.description}
                  onChange={(e) =>
                    handleFieldChange("description", e.target.value)
                  }
                  className="w-full rounded-xl border border-linen bg-white px-3.5 py-2.5 text-sm text-ink focus:border-pine focus:outline-none"
                  aria-invalid={Boolean(errors.description)}
                />
                {errors.description && (
                  <p className="mt-1 text-xs text-amber-warm">
                    {errors.description}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Logo & Banner Previews */}
          <section className="space-y-4 rounded-3xl border border-linen bg-white p-6 shadow-xs">
            <h2 className="font-display text-lg font-semibold text-ink">
              Logo &amp; Banner Previews
            </h2>

            <div>
              <p className="mb-1.5 text-xs font-medium text-ink-secondary">
                Store Logo
              </p>
              <div className="flex items-center gap-3">
                <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-linen bg-surface">
                  <Image
                    src={values.logo}
                    alt={`${values.name} logo preview`}
                    fill
                    sizes="56px"
                    unoptimized={!values.logo.startsWith("/")}
                    className="object-cover"
                  />
                </div>
                <select
                  aria-label="Select store logo preset"
                  value={values.logo}
                  onChange={(e) => handleFieldChange("logo", e.target.value)}
                  className="h-10 w-full rounded-xl border border-linen bg-white px-2.5 text-xs text-ink focus:border-pine focus:outline-none"
                >
                  {SELLER_IMAGE_PRESETS.map((preset) => (
                    <option key={preset.src} value={preset.src}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-medium text-ink-secondary">
                Storefront Banner
              </p>
              <div className="relative h-28 overflow-hidden rounded-2xl border border-linen bg-surface">
                <Image
                  src={values.banner}
                  alt={`${values.name} banner preview`}
                  fill
                  sizes="(max-width: 1024px) 100vw, 360px"
                  unoptimized={!values.banner.startsWith("/")}
                  className="object-cover"
                />
              </div>
              <select
                aria-label="Select storefront banner preset"
                value={values.banner}
                onChange={(e) => handleFieldChange("banner", e.target.value)}
                className="mt-2.5 h-10 w-full rounded-xl border border-linen bg-white px-2.5 text-xs text-ink focus:border-pine focus:outline-none"
              >
                {SELLER_IMAGE_PRESETS.map((preset) => (
                  <option key={preset.src} value={preset.src}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>
          </section>
        </div>

        {/* Brand Story & Policies */}
        <section className="space-y-4 rounded-3xl border border-linen bg-white p-6 shadow-xs">
          <h2 className="font-display text-lg font-semibold text-ink">
            Brand Story &amp; Store Policies
          </h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <label
                htmlFor="store-about-intro"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                About Headline *
              </label>
              <Input
                id="store-about-intro"
                value={values.aboutIntro}
                onChange={(e) =>
                  handleFieldChange("aboutIntro", e.target.value)
                }
                aria-invalid={Boolean(errors.aboutIntro)}
              />
              {errors.aboutIntro && (
                <p className="mt-1 text-xs text-amber-warm">
                  {errors.aboutIntro}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="store-about-story"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Studio Story *
              </label>
              <textarea
                id="store-about-story"
                rows={4}
                value={values.aboutStory}
                onChange={(e) =>
                  handleFieldChange("aboutStory", e.target.value)
                }
                className="w-full rounded-xl border border-linen bg-white px-3.5 py-2.5 text-sm text-ink focus:border-pine focus:outline-none"
                aria-invalid={Boolean(errors.aboutStory)}
              />
              {errors.aboutStory && (
                <p className="mt-1 text-xs text-amber-warm">
                  {errors.aboutStory}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="store-highlights"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Sustainability Highlights (One per line)
              </label>
              <textarea
                id="store-highlights"
                rows={4}
                value={highlightsInput}
                onChange={(e) => {
                  setHighlightsInput(e.target.value);
                  setSavedNotice(null);
                }}
                className="w-full rounded-xl border border-linen bg-white px-3.5 py-2.5 text-sm text-ink focus:border-pine focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="store-shipping-policy"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Shipping Policy *
              </label>
              <textarea
                id="store-shipping-policy"
                rows={3}
                value={values.shippingPolicy}
                onChange={(e) =>
                  handleFieldChange("shippingPolicy", e.target.value)
                }
                className="w-full rounded-xl border border-linen bg-white px-3.5 py-2.5 text-sm text-ink focus:border-pine focus:outline-none"
                aria-invalid={Boolean(errors.shippingPolicy)}
              />
              {errors.shippingPolicy && (
                <p className="mt-1 text-xs text-amber-warm">
                  {errors.shippingPolicy}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="store-returns-policy"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Returns Policy *
              </label>
              <textarea
                id="store-returns-policy"
                rows={3}
                value={values.returnsPolicy}
                onChange={(e) =>
                  handleFieldChange("returnsPolicy", e.target.value)
                }
                className="w-full rounded-xl border border-linen bg-white px-3.5 py-2.5 text-sm text-ink focus:border-pine focus:outline-none"
                aria-invalid={Boolean(errors.returnsPolicy)}
              />
              {errors.returnsPolicy && (
                <p className="mt-1 text-xs text-amber-warm">
                  {errors.returnsPolicy}
                </p>
              )}
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="store-cancellation-policy"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Cancellation Policy *
              </label>
              <textarea
                id="store-cancellation-policy"
                rows={2}
                value={values.cancellationPolicy}
                onChange={(e) =>
                  handleFieldChange("cancellationPolicy", e.target.value)
                }
                className="w-full rounded-xl border border-linen bg-white px-3.5 py-2.5 text-sm text-ink focus:border-pine focus:outline-none"
                aria-invalid={Boolean(errors.cancellationPolicy)}
              />
              {errors.cancellationPolicy && (
                <p className="mt-1 text-xs text-amber-warm">
                  {errors.cancellationPolicy}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-linen bg-white p-5 shadow-xs">
          <div>
            {hasCustomSettings && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  onReset();
                  setSavedNotice("Restored demo defaults for this store.");
                }}
                className="gap-1.5 text-ink-secondary"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset to Demo Default
              </Button>
            )}
          </div>

          <div className="flex items-center gap-3">
            <Button type="button" variant="outline" onClick={handleCancel}>
              Cancel
            </Button>
            <Button type="submit" className="gap-2">
              <Save className="h-4 w-4" />
              Save Settings
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function SellerSettingsClient() {
  const {
    activeStore,
    activeStoreSettings,
    hasCustomStoreSettings,
    saveStoreSettings,
    resetStoreSettings,
  } = useSeller();

  return (
    <StoreSettingsEditor
      key={activeStore.slug}
      storeSlug={activeStore.slug}
      initialSettings={activeStoreSettings}
      hasCustomSettings={hasCustomStoreSettings}
      onSave={saveStoreSettings}
      onReset={resetStoreSettings}
    />
  );
}
