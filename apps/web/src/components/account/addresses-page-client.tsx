"use client";

import * as React from "react";
import { Check, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { validateAddressForm } from "@/lib/account";
import type {
  AddressFormValues,
  AddressValidationErrors,
  SavedAddress,
} from "@/types/account";
import { cn } from "@/lib/utils";
import { useStorefront } from "@/components/providers/storefront-provider";
import { AccountShell } from "@/components/account/account-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const EMPTY_ADDRESS_FORM: AddressFormValues = {
  label: "",
  houseDetails: "",
  street: "",
  city: "",
  state: "",
  pinCode: "",
  landmark: "",
  isDefault: false,
};

/** Address book CRUD management UI at /account/addresses with delete confirmation. */
export function AddressesPageClient() {
  const {
    isHydrated,
    savedAddresses,
    addSavedAddress,
    updateSavedAddress,
    deleteSavedAddress,
    setDefaultAddress,
  } = useStorefront();

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [formValues, setFormValues] =
    React.useState<AddressFormValues>(EMPTY_ADDRESS_FORM);
  const [errors, setErrors] = React.useState<AddressValidationErrors>({});
  const [pendingDeleteId, setPendingDeleteId] = React.useState<string | null>(
    null
  );

  const openAddForm = () => {
    setEditingId(null);
    setFormValues({
      ...EMPTY_ADDRESS_FORM,
      isDefault: savedAddresses.length === 0,
    });
    setErrors({});
    setFormOpen(true);
  };

  const openEditForm = (addr: SavedAddress) => {
    setEditingId(addr.id);
    setFormValues({
      label: addr.label,
      houseDetails: addr.houseDetails,
      street: addr.street,
      city: addr.city,
      state: addr.state,
      pinCode: addr.pinCode,
      landmark: addr.landmark,
      isDefault: addr.isDefault,
    });
    setErrors({});
    setFormOpen(true);
  };

  const handleCloseForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setErrors({});
  };

  const updateField = <K extends keyof AddressFormValues>(
    field: K,
    val: AddressFormValues[K]
  ) => {
    setFormValues((prev) => ({
      ...prev,
      [field]:
        field === "pinCode" && typeof val === "string"
          ? val.replace(/\s+/g, "")
          : val,
    }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleSave = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateAddressForm(formValues);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }

    if (editingId) {
      updateSavedAddress({ id: editingId, ...formValues });
    } else {
      addSavedAddress(formValues);
    }

    handleCloseForm();
  };

  return (
    <AccountShell
      title="Saved Addresses"
      subtitle="Manage demonstration delivery addresses and choose a default parcel destination."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Account", href: "/account" },
        { label: "Addresses" },
      ]}
    >
      {!isHydrated ? (
        <div
          role="status"
          aria-label="Loading saved addresses"
          className="h-64 animate-pulse rounded-3xl border border-linen bg-surface"
        />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-secondary">
              {savedAddresses.length}{" "}
              {savedAddresses.length === 1 ? "address" : "addresses"} saved
              locally
            </p>
            {!formOpen ? (
              <Button variant="primary" size="sm" onClick={openAddForm}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Address
              </Button>
            ) : null}
          </div>

          {formOpen ? (
            <form
              onSubmit={handleSave}
              noValidate
              className="rounded-3xl border border-linen bg-surface/75 p-6"
            >
              <h2 className="font-display text-xl font-semibold text-ink">
                {editingId ? "Edit Address" : "Add New Address"}
              </h2>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="addr-label"
                    className="mb-1.5 block text-xs font-semibold text-ink"
                  >
                    Address Label *
                  </label>
                  <Input
                    id="addr-label"
                    value={formValues.label}
                    onChange={(e) => updateField("label", e.target.value)}
                    placeholder="e.g., Home, Studio"
                    aria-invalid={Boolean(errors.label)}
                    className={cn(errors.label && "border-[#b54d38]")}
                  />
                  {errors.label ? (
                    <p
                      role="alert"
                      className="mt-1 text-xs font-medium text-[#9a3b29]"
                    >
                      {errors.label}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor="addr-pinCode"
                    className="mb-1.5 block text-xs font-semibold text-ink"
                  >
                    PIN Code *
                  </label>
                  <Input
                    id="addr-pinCode"
                    inputMode="numeric"
                    maxLength={6}
                    value={formValues.pinCode}
                    onChange={(e) => updateField("pinCode", e.target.value)}
                    placeholder="560038"
                    aria-invalid={Boolean(errors.pinCode)}
                    className={cn(errors.pinCode && "border-[#b54d38]")}
                  />
                  {errors.pinCode ? (
                    <p
                      role="alert"
                      className="mt-1 text-xs font-medium text-[#9a3b29]"
                    >
                      {errors.pinCode}
                    </p>
                  ) : null}
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="addr-house"
                    className="mb-1.5 block text-xs font-semibold text-ink"
                  >
                    House / Flat / Building Details *
                  </label>
                  <Input
                    id="addr-house"
                    value={formValues.houseDetails}
                    onChange={(e) =>
                      updateField("houseDetails", e.target.value)
                    }
                    placeholder="Flat 4B, Maple Courtyard"
                    aria-invalid={Boolean(errors.houseDetails)}
                    className={cn(errors.houseDetails && "border-[#b54d38]")}
                  />
                  {errors.houseDetails ? (
                    <p
                      role="alert"
                      className="mt-1 text-xs font-medium text-[#9a3b29]"
                    >
                      {errors.houseDetails}
                    </p>
                  ) : null}
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="addr-street"
                    className="mb-1.5 block text-xs font-semibold text-ink"
                  >
                    Street / Locality *
                  </label>
                  <Input
                    id="addr-street"
                    value={formValues.street}
                    onChange={(e) => updateField("street", e.target.value)}
                    placeholder="12th Main Road, Indiranagar"
                    aria-invalid={Boolean(errors.street)}
                    className={cn(errors.street && "border-[#b54d38]")}
                  />
                  {errors.street ? (
                    <p
                      role="alert"
                      className="mt-1 text-xs font-medium text-[#9a3b29]"
                    >
                      {errors.street}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor="addr-city"
                    className="mb-1.5 block text-xs font-semibold text-ink"
                  >
                    City *
                  </label>
                  <Input
                    id="addr-city"
                    value={formValues.city}
                    onChange={(e) => updateField("city", e.target.value)}
                    placeholder="Bengaluru"
                    aria-invalid={Boolean(errors.city)}
                    className={cn(errors.city && "border-[#b54d38]")}
                  />
                  {errors.city ? (
                    <p
                      role="alert"
                      className="mt-1 text-xs font-medium text-[#9a3b29]"
                    >
                      {errors.city}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor="addr-state"
                    className="mb-1.5 block text-xs font-semibold text-ink"
                  >
                    State *
                  </label>
                  <Input
                    id="addr-state"
                    value={formValues.state}
                    onChange={(e) => updateField("state", e.target.value)}
                    placeholder="Karnataka"
                    aria-invalid={Boolean(errors.state)}
                    className={cn(errors.state && "border-[#b54d38]")}
                  />
                  {errors.state ? (
                    <p
                      role="alert"
                      className="mt-1 text-xs font-medium text-[#9a3b29]"
                    >
                      {errors.state}
                    </p>
                  ) : null}
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="addr-landmark"
                    className="mb-1.5 block text-xs font-semibold text-ink"
                  >
                    Landmark (Optional)
                  </label>
                  <Input
                    id="addr-landmark"
                    value={formValues.landmark}
                    onChange={(e) => updateField("landmark", e.target.value)}
                    placeholder="Near Botanical Park"
                  />
                </div>
              </div>

              <label className="mt-4 flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
                <input
                  type="checkbox"
                  checked={formValues.isDefault}
                  onChange={(e) => updateField("isDefault", e.target.checked)}
                  className="h-4 w-4 rounded accent-pine"
                />
                <span>Mark as default delivery address</span>
              </label>

              <div className="mt-5 flex flex-wrap gap-3 border-t border-linen pt-4">
                <Button type="submit" size="md">
                  {editingId ? "Update Address" : "Save Address"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={handleCloseForm}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : null}

          {savedAddresses.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-linen bg-surface/65 px-6 py-16 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-sage text-pine">
                <MapPin className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="mt-4 font-display text-2xl font-semibold text-ink">
                No saved addresses
              </h2>
              <p className="mt-2 max-w-md text-sm text-ink-secondary">
                Add a delivery address to preview managing your shipping
                destinations.
              </p>
              <Button
                variant="primary"
                size="sm"
                className="mt-5"
                onClick={openAddForm}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Your First Address
              </Button>
            </div>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2">
              {savedAddresses.map((addr) => {
                const confirmingDelete = pendingDeleteId === addr.id;
                return (
                  <li
                    key={addr.id}
                    className={cn(
                      "flex flex-col justify-between rounded-3xl border bg-white p-5",
                      addr.isDefault ? "border-pine" : "border-linen"
                    )}
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-display text-lg font-semibold text-ink">
                          {addr.label}
                        </span>
                        {addr.isDefault ? (
                          <Badge variant="eco">
                            <Check className="h-3 w-3" aria-hidden="true" />
                            Default
                          </Badge>
                        ) : null}
                      </div>

                      <address className="mt-3 not-italic text-sm leading-relaxed text-ink-secondary">
                        <span className="block text-ink">
                          {addr.houseDetails}
                        </span>
                        <span className="block">{addr.street}</span>
                        <span className="block">
                          {addr.city}, {addr.state} –{" "}
                          <span className="font-mono font-medium text-ink">
                            {addr.pinCode}
                          </span>
                        </span>
                        {addr.landmark ? (
                          <span className="mt-0.5 block text-xs text-ink-muted">
                            Landmark: {addr.landmark}
                          </span>
                        ) : null}
                      </address>
                    </div>

                    <div className="mt-5 border-t border-linen pt-4">
                      {confirmingDelete ? (
                        <div
                          role="alertdialog"
                          aria-label={`Confirm deleting ${addr.label}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#fdf7f5] p-3 text-xs"
                        >
                          <span className="font-semibold text-[#8a3423]">
                            Delete &ldquo;{addr.label}&rdquo;?
                          </span>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                deleteSavedAddress(addr.id);
                                setPendingDeleteId(null);
                              }}
                              className="rounded-full bg-[#9a3b29] px-3 py-1 font-semibold text-white hover:bg-[#7d2f20] cursor-pointer"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteId(null)}
                              className="rounded-full border border-linen bg-white px-3 py-1 font-semibold text-ink hover:bg-surface cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {!addr.isDefault ? (
                            <button
                              type="button"
                              onClick={() => setDefaultAddress(addr.id)}
                              className="text-xs font-semibold text-pine hover:underline cursor-pointer"
                            >
                              Set as Default
                            </button>
                          ) : (
                            <span className="text-xs text-ink-muted">
                              Primary destination
                            </span>
                          )}

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditForm(addr)}
                              className="inline-flex items-center gap-1 rounded-full border border-linen bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteId(addr.id)}
                              className="inline-flex items-center gap-1 rounded-full border border-linen bg-white px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:border-[#e6cbc4] hover:text-[#9a3b29] cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              Delete
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </AccountShell>
  );
}
