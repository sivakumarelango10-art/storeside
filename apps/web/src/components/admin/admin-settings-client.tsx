"use client";

import * as React from "react";
import { CheckCircle2, RotateCcw, Save } from "lucide-react";
import { useAdmin } from "@/components/providers/admin-provider";
import { validatePlatformSettings } from "@/lib/admin";
import type { PlatformSettings, PlatformSettingsErrors } from "@/types/admin";

function PlatformSettingsForm({
  initialSettings,
  onSave,
  onReset,
}: {
  initialSettings: PlatformSettings;
  onSave: (next: PlatformSettings) => void;
  onReset: () => void;
}) {
  const [values, setValues] = React.useState<PlatformSettings>(initialSettings);
  const [errors, setErrors] = React.useState<PlatformSettingsErrors>({});
  const [savedNotice, setSavedNotice] = React.useState<string | null>(null);

  const handleChange = <K extends keyof PlatformSettings>(
    field: K,
    nextValue: PlatformSettings[K],
  ) => {
    setValues((prev) => ({ ...prev, [field]: nextValue }));
    if (field in errors) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    setSavedNotice(null);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationErrors = validatePlatformSettings(values);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }
    onSave(values);
    setSavedNotice(
      "Platform settings saved to local browser demo state (environment config unchanged).",
    );
  };

  const handleCancel = () => {
    setValues(initialSettings);
    setErrors({});
    setSavedNotice(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Configuration
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-zinc-950">
            Platform Settings
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Configure demo branding, contact details, shipping display defaults,
            and notification preferences locally.
          </p>
        </div>

        <span className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700">
          Demo Config Only
        </span>
      </div>

      {savedNotice && (
        <div className="flex items-center gap-2 rounded-2xl border border-zinc-200 bg-zinc-950 px-4 py-3 text-xs font-medium text-white">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        {/* Platform Name & Branding */}
        <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
          <h2 className="font-display text-lg font-semibold text-zinc-950">
            Platform Name, Branding &amp; Contact
          </h2>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="platform-name"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Platform Name *
              </label>
              <input
                id="platform-name"
                value={values.platformName}
                onChange={(e) => handleChange("platformName", e.target.value)}
                className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
              {errors.platformName && (
                <p className="mt-1 text-xs text-zinc-700">
                  {errors.platformName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="platform-tagline"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Tagline *
              </label>
              <input
                id="platform-tagline"
                value={values.tagline}
                onChange={(e) => handleChange("tagline", e.target.value)}
                className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
              {errors.tagline && (
                <p className="mt-1 text-xs text-zinc-700">{errors.tagline}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="platform-email"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Support Email *
              </label>
              <input
                id="platform-email"
                type="email"
                value={values.supportEmail}
                onChange={(e) => handleChange("supportEmail", e.target.value)}
                className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
              {errors.supportEmail && (
                <p className="mt-1 text-xs text-zinc-700">
                  {errors.supportEmail}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="platform-phone"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Support Phone *
              </label>
              <input
                id="platform-phone"
                value={values.supportPhone}
                onChange={(e) => handleChange("supportPhone", e.target.value)}
                className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
              {errors.supportPhone && (
                <p className="mt-1 text-xs text-zinc-700">
                  {errors.supportPhone}
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="platform-hq"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Headquarters Location *
              </label>
              <input
                id="platform-hq"
                value={values.headquarters}
                onChange={(e) => handleChange("headquarters", e.target.value)}
                className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
              {errors.headquarters && (
                <p className="mt-1 text-xs text-zinc-700">
                  {errors.headquarters}
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="platform-description"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Platform Description *
              </label>
              <textarea
                id="platform-description"
                rows={3}
                value={values.description}
                onChange={(e) => handleChange("description", e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
              {errors.description && (
                <p className="mt-1 text-xs text-zinc-700">
                  {errors.description}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Marketplace Categories & Shipping Defaults */}
        <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
          <h2 className="font-display text-lg font-semibold text-zinc-950">
            Marketplace Categories &amp; Shipping Display Defaults
          </h2>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="platform-categories"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Featured Marketplace Categories
              </label>
              <input
                id="platform-categories"
                value={values.featuredCategoriesSummary}
                onChange={(e) =>
                  handleChange("featuredCategoriesSummary", e.target.value)
                }
                className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="platform-free-shipping"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Free Shipping Display Threshold (USD)
              </label>
              <input
                id="platform-free-shipping"
                type="number"
                step="0.01"
                value={values.freeShippingThresholdDollars}
                onChange={(e) =>
                  handleChange("freeShippingThresholdDollars", e.target.value)
                }
                className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 font-mono text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
              {errors.freeShippingThresholdDollars && (
                <p className="mt-1 text-xs text-zinc-700">
                  {errors.freeShippingThresholdDollars}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="platform-std-shipping"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Standard Shipping Display Fee (USD)
              </label>
              <input
                id="platform-std-shipping"
                type="number"
                step="0.01"
                value={values.standardShippingFeeDollars}
                onChange={(e) =>
                  handleChange("standardShippingFeeDollars", e.target.value)
                }
                className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 font-mono text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
              {errors.standardShippingFeeDollars && (
                <p className="mt-1 text-xs text-zinc-700">
                  {errors.standardShippingFeeDollars}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Demo Notification Preferences & General Config */}
        <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
          <h2 className="font-display text-lg font-semibold text-zinc-950">
            Demo Notification Preferences &amp; General Options
          </h2>

          <div className="mt-4 space-y-3 text-sm text-zinc-800">
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={values.notifyNewSeller}
                onChange={(e) =>
                  handleChange("notifyNewSeller", e.target.checked)
                }
                className="h-4 w-4 rounded border-zinc-300 accent-zinc-950"
              />
              <span>Notify demo console when seller status changes</span>
            </label>
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={values.notifyFlaggedProduct}
                onChange={(e) =>
                  handleChange("notifyFlaggedProduct", e.target.checked)
                }
                className="h-4 w-4 rounded border-zinc-300 accent-zinc-950"
              />
              <span>Highlight flagged products in demo alert badge</span>
            </label>
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={values.notifyOrderPlaced}
                onChange={(e) =>
                  handleChange("notifyOrderPlaced", e.target.checked)
                }
                className="h-4 w-4 rounded border-zinc-300 accent-zinc-950"
              />
              <span>Include demo checkout orders in activity summary</span>
            </label>
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={values.demoBannerEnabled}
                onChange={(e) =>
                  handleChange("demoBannerEnabled", e.target.checked)
                }
                className="h-4 w-4 rounded border-zinc-300 accent-zinc-950"
              />
              <span>Display prototype preview indicator in admin console</span>
            </label>
          </div>
        </section>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-zinc-200 bg-white p-5 shadow-xs">
          <button
            type="button"
            onClick={() => {
              onReset();
              setSavedNotice("Restored default demo platform settings.");
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:underline"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to Defaults
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-full border border-zinc-200 bg-white px-5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-full bg-zinc-950 px-5 py-2 text-xs font-medium text-white hover:bg-zinc-800"
            >
              <Save className="h-3.5 w-3.5" />
              Save Settings
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function AdminSettingsClient() {
  const { platformSettings, savePlatformSettings, resetPlatformSettings } =
    useAdmin();

  return (
    <PlatformSettingsForm
      key={JSON.stringify(platformSettings)}
      initialSettings={platformSettings}
      onSave={savePlatformSettings}
      onReset={resetPlatformSettings}
    />
  );
}
