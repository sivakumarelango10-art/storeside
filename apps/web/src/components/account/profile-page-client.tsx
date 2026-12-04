"use client";

import * as React from "react";
import { CheckCircle2, Info, Pencil } from "lucide-react";
import { validateProfileForm } from "@/lib/account";
import type { CustomerProfile, ProfileValidationErrors } from "@/types/account";
import { cn } from "@/lib/utils";
import { useStorefront } from "@/components/providers/storefront-provider";
import { AccountShell } from "@/components/account/account-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Demo customer profile view and edit UI at /account/profile. */
export function ProfilePageClient() {
  const { isHydrated, customerProfile, updateCustomerProfile } =
    useStorefront();

  const [isEditing, setIsEditing] = React.useState(false);
  const [draft, setDraft] = React.useState<CustomerProfile>(customerProfile);
  const [errors, setErrors] = React.useState<ProfileValidationErrors>({});
  const [savedNotice, setSavedNotice] = React.useState(false);

  const startEditing = () => {
    setDraft(customerProfile);
    setErrors({});
    setSavedNotice(false);
    setIsEditing(true);
  };

  const handleCancel = () => {
    setDraft(customerProfile);
    setErrors({});
    setIsEditing(false);
  };

  const handleSave = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateProfileForm(draft);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }
    setErrors({});
    updateCustomerProfile(draft);
    setIsEditing(false);
    setSavedNotice(true);
  };

  return (
    <AccountShell
      title="Customer Profile"
      subtitle="View or edit your local demonstration contact details."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Account", href: "/account" },
        { label: "Profile" },
      ]}
    >
      {!isHydrated ? (
        <div
          role="status"
          aria-label="Loading profile"
          className="h-64 animate-pulse rounded-3xl border border-linen bg-surface"
        />
      ) : (
        <div className="space-y-5">
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#ebd9c1] bg-[#faf3e8]/75 p-4 text-xs leading-relaxed text-[#6b4219]">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              <strong>Demo Profile Only:</strong> Updates are saved in local
              browser storage for UI preview and are not synced to a backend
              account.
            </p>
          </div>

          {savedNotice ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-semibold text-pine"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              Profile preview updated locally in this browser.
            </div>
          ) : null}

          <section className="rounded-3xl border border-linen bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linen pb-4">
              <h2 className="font-display text-xl font-semibold text-ink">
                Personal Information
              </h2>
              {!isEditing ? (
                <Button variant="outline" size="sm" onClick={startEditing}>
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Edit Profile
                </Button>
              ) : null}
            </div>

            {!isEditing ? (
              <dl className="mt-5 grid gap-5 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-ink-muted">
                    Full Name
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-ink">
                    {customerProfile.fullName}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-ink-muted">
                    Email Address
                  </dt>
                  <dd className="mt-1 text-sm text-ink-secondary">
                    {customerProfile.email}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-ink-muted">
                    Mobile Number
                  </dt>
                  <dd className="mt-1 font-mono text-sm text-ink-secondary">
                    {customerProfile.mobileNumber}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-ink-muted">
                    Delivery Preference
                  </dt>
                  <dd className="mt-1 text-sm text-ink-secondary">
                    {customerProfile.preferredFulfillmentNote ||
                      "No note specified"}
                  </dd>
                </div>
              </dl>
            ) : (
              <form onSubmit={handleSave} noValidate className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="profile-fullName"
                      className="mb-1.5 block text-xs font-semibold text-ink"
                    >
                      Full Name
                      <span className="ml-0.5 text-[#9a3b29]" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <Input
                      id="profile-fullName"
                      value={draft.fullName}
                      onChange={(e) => {
                        setDraft((p) => ({ ...p, fullName: e.target.value }));
                        if (errors.fullName)
                          setErrors((p) => ({ ...p, fullName: undefined }));
                      }}
                      aria-invalid={Boolean(errors.fullName)}
                      className={cn(
                        errors.fullName &&
                          "border-[#b54d38] focus-visible:ring-[#b54d38]"
                      )}
                    />
                    {errors.fullName ? (
                      <p
                        role="alert"
                        className="mt-1.5 text-xs font-medium text-[#9a3b29]"
                      >
                        {errors.fullName}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label
                      htmlFor="profile-email"
                      className="mb-1.5 block text-xs font-semibold text-ink"
                    >
                      Email Address
                      <span className="ml-0.5 text-[#9a3b29]" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <Input
                      id="profile-email"
                      type="email"
                      value={draft.email}
                      onChange={(e) => {
                        setDraft((p) => ({ ...p, email: e.target.value }));
                        if (errors.email)
                          setErrors((p) => ({ ...p, email: undefined }));
                      }}
                      aria-invalid={Boolean(errors.email)}
                      className={cn(
                        errors.email &&
                          "border-[#b54d38] focus-visible:ring-[#b54d38]"
                      )}
                    />
                    {errors.email ? (
                      <p
                        role="alert"
                        className="mt-1.5 text-xs font-medium text-[#9a3b29]"
                      >
                        {errors.email}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label
                      htmlFor="profile-mobile"
                      className="mb-1.5 block text-xs font-semibold text-ink"
                    >
                      Mobile Number
                      <span className="ml-0.5 text-[#9a3b29]" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <Input
                      id="profile-mobile"
                      type="tel"
                      inputMode="tel"
                      value={draft.mobileNumber}
                      onChange={(e) => {
                        setDraft((p) => ({
                          ...p,
                          mobileNumber: e.target.value,
                        }));
                        if (errors.mobileNumber)
                          setErrors((p) => ({ ...p, mobileNumber: undefined }));
                      }}
                      aria-invalid={Boolean(errors.mobileNumber)}
                      className={cn(
                        errors.mobileNumber &&
                          "border-[#b54d38] focus-visible:ring-[#b54d38]"
                      )}
                    />
                    {errors.mobileNumber ? (
                      <p
                        role="alert"
                        className="mt-1.5 text-xs font-medium text-[#9a3b29]"
                      >
                        {errors.mobileNumber}
                      </p>
                    ) : null}
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="profile-note"
                      className="mb-1.5 block text-xs font-semibold text-ink"
                    >
                      Delivery Preference Note (Optional)
                    </label>
                    <Input
                      id="profile-note"
                      value={draft.preferredFulfillmentNote}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          preferredFulfillmentNote: e.target.value,
                        }))
                      }
                      placeholder="e.g., Plastic-free wrap only, call on arrival"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 border-t border-linen pt-4">
                  <Button type="submit" size="md">
                    Save Changes
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    onClick={handleCancel}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </AccountShell>
  );
}
