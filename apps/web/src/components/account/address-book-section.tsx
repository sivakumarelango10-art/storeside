"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { getApiErrorMessage } from "@/lib/api-client";
import {
  createAddress,
  deleteAddress,
  listAddresses,
  setDefaultAddress,
  updateAddress,
} from "@/lib/api/addresses";
import type { SaveAddressInput, UserAddress } from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface AddressBookSectionProps {
  onAddressesChanged?: (addresses: UserAddress[]) => void;
}

const COUNTRY_REGEX = /^[A-Z]{2}$/;

/** Self-service delivery address book managed via /api/v1/account/addresses. */
export function AddressBookSection({
  onAddressesChanged,
}: AddressBookSectionProps) {
  const { isAuthenticated, profile, getAccessToken } = useAuth();

  const [addresses, setAddresses] = React.useState<UserAddress[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [label, setLabel] = React.useState("Home");
  const [recipientName, setRecipientName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [line1, setLine1] = React.useState("");
  const [line2, setLine2] = React.useState("");
  const [city, setCity] = React.useState("");
  const [stateName, setStateName] = React.useState("");
  const [postalCode, setPostalCode] = React.useState("");
  const [countryCode, setCountryCode] = React.useState("IN");
  const [isDefault, setIsDefault] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isAuthenticated || !profile?.id) return;
    let active = true;
    const controller = new AbortController();

    void Promise.resolve().then(async () => {
      if (!active) return;
      const token = await getAccessToken();
      if (!active || !token) return;
      setLoading(true);
      setErrorMessage(null);
      try {
        const list = await listAddresses(token, controller.signal);
        if (!active) return;
        setAddresses(list);
        onAddressesChanged?.(list);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getApiErrorMessage(error));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [isAuthenticated, profile?.id, getAccessToken, onAddressesChanged]);

  const resetForm = (prefillName = "") => {
    setEditingId(null);
    setLabel("Home");
    setRecipientName(prefillName);
    setPhone("");
    setLine1("");
    setLine2("");
    setCity("");
    setStateName("");
    setPostalCode("");
    setCountryCode("IN");
    setIsDefault(addresses.length === 0);
  };

  const openCreate = () => {
    setErrorMessage(null);
    setNotice(null);
    if (formOpen && !editingId) {
      setFormOpen(false);
      return;
    }
    resetForm(profile?.fullName ?? "");
    setFormOpen(true);
  };

  const openEdit = (addr: UserAddress) => {
    setErrorMessage(null);
    setNotice(null);
    setEditingId(addr.id);
    setLabel(addr.label ?? "");
    setRecipientName(addr.recipientName);
    setPhone(addr.phone ?? "");
    setLine1(addr.line1);
    setLine2(addr.line2 ?? "");
    setCity(addr.city);
    setStateName(addr.state);
    setPostalCode(addr.postalCode);
    setCountryCode(addr.countryCode);
    setIsDefault(addr.isDefault);
    setFormOpen(true);
  };

  const reloadAddresses = async (token: string) => {
    const fresh = await listAddresses(token);
    setAddresses(fresh);
    onAddressesChanged?.(fresh);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setNotice(null);

    if (recipientName.trim().length < 2) {
      setErrorMessage("Recipient name is required (at least 2 characters).");
      return;
    }
    if (line1.trim().length < 3) {
      setErrorMessage("Street address line 1 is required.");
      return;
    }
    if (city.trim().length < 2 || stateName.trim().length < 2) {
      setErrorMessage("City and state are required.");
      return;
    }
    if (postalCode.trim().length < 3) {
      setErrorMessage("Postal code is required.");
      return;
    }
    const normalizedCountry = countryCode.trim().toUpperCase();
    if (!COUNTRY_REGEX.test(normalizedCountry)) {
      setErrorMessage("Country code must be a 2-letter ISO code (e.g. IN).");
      return;
    }

    const token = await getAccessToken();
    if (!token) return;

    const payload: SaveAddressInput = {
      label: label.trim() || null,
      recipientName: recipientName.trim(),
      phone: phone.trim() || null,
      line1: line1.trim(),
      line2: line2.trim() || null,
      city: city.trim(),
      state: stateName.trim(),
      postalCode: postalCode.trim(),
      countryCode: normalizedCountry,
      isDefault,
    };

    setSaving(true);
    try {
      if (editingId) {
        await updateAddress(token, editingId, payload);
        setNotice("Delivery address updated.");
      } else {
        await createAddress(token, payload);
        setNotice("Delivery address saved.");
      }
      setFormOpen(false);
      resetForm();
      await reloadAddresses(token);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (addressId: string) => {
    const token = await getAccessToken();
    if (!token) return;
    setBusyId(addressId);
    setErrorMessage(null);
    setNotice(null);
    try {
      await setDefaultAddress(token, addressId);
      setNotice("Default delivery address updated.");
      await reloadAddresses(token);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (addressId: string) => {
    const token = await getAccessToken();
    if (!token) return;
    setBusyId(addressId);
    setErrorMessage(null);
    setNotice(null);
    try {
      await deleteAddress(token, addressId);
      if (editingId === addressId) {
        setFormOpen(false);
        setEditingId(null);
      }
      setNotice("Delivery address deleted.");
      await reloadAddresses(token);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      id="addresses"
      aria-labelledby="account-addresses-heading"
      className="mt-8 rounded-3xl border border-linen bg-white p-6 shadow-xs"
    >
      <div className="flex flex-col justify-between gap-4 border-b border-linen pb-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-sage text-pine">
            <MapPin className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2
              id="account-addresses-heading"
              className="font-display text-xl font-semibold text-ink"
            >
              Delivery Addresses
            </h2>
            <p className="text-xs text-ink-muted">
              Saved shipping addresses available at checkout
            </p>
          </div>
        </div>

        <Button
          variant={formOpen && !editingId ? "outline" : "primary"}
          size="sm"
          onClick={openCreate}
        >
          {formOpen && !editingId ? (
            <>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Close
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Address
            </>
          )}
        </Button>
      </div>

      {notice ? (
        <div
          role="status"
          className="mt-4 flex items-start gap-2 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {formOpen ? (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="mt-5 space-y-4 rounded-2xl border border-[#cfe0d4] bg-surface/65 p-5"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-ink">
              {editingId ? "Edit Delivery Address" : "New Delivery Address"}
            </h3>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditingId(null);
              }}
              className="text-xs font-semibold text-ink-secondary hover:text-ink cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="addr-label"
                className="block text-xs font-semibold text-ink uppercase"
              >
                Label (Optional)
              </label>
              <Input
                id="addr-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Home / Studio"
                className="mt-1.5"
              />
            </div>

            <div>
              <label
                htmlFor="addr-recipient"
                className="block text-xs font-semibold text-ink uppercase"
              >
                Recipient Name
              </label>
              <Input
                id="addr-recipient"
                required
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="Full name"
                className="mt-1.5"
              />
            </div>

            <div>
              <label
                htmlFor="addr-phone"
                className="block text-xs font-semibold text-ink uppercase"
              >
                Phone
              </label>
              <Input
                id="addr-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 9876543210"
                className="mt-1.5"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="addr-line1"
                className="block text-xs font-semibold text-ink uppercase"
              >
                Address Line 1
              </label>
              <Input
                id="addr-line1"
                required
                value={line1}
                onChange={(e) => setLine1(e.target.value)}
                placeholder="House no., street, building"
                className="mt-1.5"
              />
            </div>

            <div>
              <label
                htmlFor="addr-line2"
                className="block text-xs font-semibold text-ink uppercase"
              >
                Address Line 2 (Optional)
              </label>
              <Input
                id="addr-line2"
                value={line2}
                onChange={(e) => setLine2(e.target.value)}
                placeholder="Landmark, apartment"
                className="mt-1.5"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label
                htmlFor="addr-city"
                className="block text-xs font-semibold text-ink uppercase"
              >
                City
              </label>
              <Input
                id="addr-city"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Bengaluru"
                className="mt-1.5"
              />
            </div>

            <div>
              <label
                htmlFor="addr-state"
                className="block text-xs font-semibold text-ink uppercase"
              >
                State
              </label>
              <Input
                id="addr-state"
                required
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                placeholder="Karnataka"
                className="mt-1.5"
              />
            </div>

            <div>
              <label
                htmlFor="addr-postal"
                className="block text-xs font-semibold text-ink uppercase"
              >
                Postal Code
              </label>
              <Input
                id="addr-postal"
                required
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                placeholder="560038"
                className="mt-1.5 font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="addr-country"
                className="block text-xs font-semibold text-ink uppercase"
              >
                Country
              </label>
              <Input
                id="addr-country"
                required
                maxLength={2}
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                className="mt-1.5 font-mono uppercase"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-ink">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="h-4 w-4 rounded border-linen text-pine focus:ring-pine"
            />
            Set as default delivery address
          </label>

          <div>
            <Button type="submit" variant="primary" size="sm" disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Saving Address...
                </>
              ) : editingId ? (
                "Update Address"
              ) : (
                "Save Address"
              )}
            </Button>
          </div>
        </form>
      ) : null}

      <div className="mt-5">
        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {[1, 2].map((slot) => (
              <div
                key={slot}
                className="h-28 animate-pulse rounded-2xl bg-surface-muted"
              />
            ))}
          </div>
        ) : addresses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-linen bg-surface/60 p-6 text-center text-xs text-ink-secondary">
            No saved delivery addresses yet. Add one now or enter one directly at checkout.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {addresses.map((addr) => {
              const isBusy = busyId === addr.id;
              return (
                <article
                  key={addr.id}
                  className={`rounded-2xl border p-4 ${
                    addr.isDefault
                      ? "border-[#cfe0d4] bg-surface-sage/35"
                      : "border-linen bg-surface/45"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">
                          {addr.recipientName}
                        </span>
                        {addr.label ? (
                          <Badge variant="neutral">{addr.label}</Badge>
                        ) : null}
                        {addr.isDefault ? (
                          <Badge variant="eco">Default</Badge>
                        ) : null}
                      </div>
                      {addr.phone ? (
                        <p className="mt-0.5 font-mono text-xs text-ink-muted">
                          {addr.phone}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                    {addr.line1}
                    {addr.line2 ? `, ${addr.line2}` : ""}
                    <br />
                    {addr.city}, {addr.state} {addr.postalCode} ({addr.countryCode})
                  </p>

                  <div className="mt-3 flex flex-wrap gap-2 border-t border-linen pt-3">
                    {!addr.isDefault ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void handleSetDefault(addr.id)}
                      >
                        <Star className="h-3.5 w-3.5" aria-hidden="true" />
                        Set Default
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => openEdit(addr)}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={() => void handleDelete(addr.id)}
                      className="text-[#9a3b29] hover:text-[#9a3b29]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Delete
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
