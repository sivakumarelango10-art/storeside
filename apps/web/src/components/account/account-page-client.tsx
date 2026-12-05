"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  Loader2,
  LogOut,
  Mail,
  Package,
  PackageCheck,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Store,
  User,
  X,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { getApiErrorMessage } from "@/lib/api-client";
import {
  acceptMyInvitation,
  declineMyInvitation,
  listMyInvitations,
} from "@/lib/api/staff";
import {
  createStore,
  getStoreById,
  listMyStores,
  updateStoreById,
} from "@/lib/api/stores";
import type {
  PendingInvitation,
  StoreSummary,
  UpdateProfileInput,
} from "@/types/api";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AddressBookSection } from "@/components/account/address-book-section";

const STORE_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CURRENCY_REGEX = /^[A-Z]{3}$/;
const RESERVED_SLUGS = new Set([
  "admin",
  "api",
  "app",
  "assets",
  "auth",
  "billing",
  "docs",
  "health",
  "root",
  "static",
  "storefront",
  "stores",
  "support",
  "system",
  "www",
]);

function hasStorePermission(
  permissions: readonly string[],
  required: string
): boolean {
  return permissions.includes("*") || permissions.includes(required);
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function slugifyStoreName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}

export function AccountPageClient() {
  const router = useRouter();
  const {
    user,
    profile,
    isLoading: isAuthLoading,
    isAuthenticated,
    authError,
    getAccessToken,
    refreshProfile,
    updateProfile,
    signOut,
  } = useAuth();

  // Profile edit form state (draft overrides prevent effect-driven cascading renders)
  const [draftFullName, setDraftFullName] = React.useState<string | null>(null);
  const [draftAvatarUrl, setDraftAvatarUrl] = React.useState<string | null>(
    null
  );
  const fullNameInput = draftFullName ?? profile?.fullName ?? "";
  const avatarUrlInput = draftAvatarUrl ?? profile?.avatarUrl ?? "";
  const [profileSaving, setProfileSaving] = React.useState(false);
  const [profileRefreshing, setProfileRefreshing] = React.useState(false);
  const [profileError, setProfileError] = React.useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = React.useState<string | null>(null);

  // Stores & invitations state
  const [stores, setStores] = React.useState<StoreSummary[]>([]);
  const [storesLoading, setStoresLoading] = React.useState(false);
  const [storesError, setStoresError] = React.useState<string | null>(null);
  const [invitations, setInvitations] = React.useState<PendingInvitation[]>([]);
  const [invitationsLoading, setInvitationsLoading] = React.useState(false);
  const [invitationActionId, setInvitationActionId] = React.useState<
    string | null
  >(null);

  // Create store form state
  const [createOpen, setCreateOpen] = React.useState(false);
  const [newStoreName, setNewStoreName] = React.useState("");
  const [newStoreSlug, setNewStoreSlug] = React.useState("");
  const [slugTouched, setSlugTouched] = React.useState(false);
  const [newStoreDesc, setNewStoreDesc] = React.useState("");
  const [newStoreCurrency, setNewStoreCurrency] = React.useState("INR");
  const [newStoreTimezone, setNewStoreTimezone] = React.useState("Asia/Kolkata");
  const [createSaving, setCreateSaving] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [storeNotice, setStoreNotice] = React.useState<string | null>(null);

  // Selected store details / edit state
  const [editingStoreId, setEditingStoreId] = React.useState<string | null>(null);
  const [editStoreName, setEditStoreName] = React.useState("");
  const [editStoreDesc, setEditStoreDesc] = React.useState("");
  const [editStoreCurrency, setEditStoreCurrency] = React.useState("INR");
  const [editStoreTimezone, setEditStoreTimezone] = React.useState("UTC");
  const [editStoreSaving, setEditStoreSaving] = React.useState(false);
  const [editStoreError, setEditStoreError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      router.replace("/login?next=/account");
    }
  }, [isAuthenticated, isAuthLoading, router]);

  const loadStoresAndInvitations = React.useCallback(
    async (signal?: AbortSignal) => {
      const token = await getAccessToken();
      if (!token) return;

      setStoresLoading(true);
      setInvitationsLoading(true);
      setStoresError(null);

      try {
        const [storesResult, invitesResult] = await Promise.allSettled([
          listMyStores(token, { page: 1, limit: 20 }, signal),
          listMyInvitations(token, signal),
        ]);

        if (signal?.aborted) return;

        if (storesResult.status === "fulfilled") {
          setStores(storesResult.value.items);
          setStoresError(null);
        } else {
          setStoresError(getApiErrorMessage(storesResult.reason));
        }

        if (invitesResult.status === "fulfilled") {
          setInvitations(invitesResult.value);
        } else if (
          !(invitesResult.reason instanceof DOMException &&
            invitesResult.reason.name === "AbortError")
        ) {
          setStoresError((current) =>
            current ??
            `Unable to load store invitations: ${getApiErrorMessage(invitesResult.reason)}`
          );
        }
      } finally {
        setStoresLoading(false);
        setInvitationsLoading(false);
      }
    },
    [getAccessToken]
  );

  React.useEffect(() => {
    if (!isAuthenticated || !profile) return;
    let active = true;
    const controller = new AbortController();

    void getAccessToken()
      .then(async (token) => {
        if (!active || !token) return;
        setStoresLoading(true);
        setInvitationsLoading(true);
        setStoresError(null);
        const [storesResult, invitesResult] = await Promise.allSettled([
          listMyStores(token, { page: 1, limit: 20 }, controller.signal),
          listMyInvitations(token, controller.signal),
        ]);
        if (!active || controller.signal.aborted) return;

        if (storesResult.status === "fulfilled") {
          setStores(storesResult.value.items);
          setStoresError(null);
        } else {
          setStoresError(getApiErrorMessage(storesResult.reason));
        }

        if (invitesResult.status === "fulfilled") {
          setInvitations(invitesResult.value);
        } else if (
          !(invitesResult.reason instanceof DOMException &&
            invitesResult.reason.name === "AbortError")
        ) {
          setStoresError((current) =>
            current ??
            `Unable to load store invitations: ${getApiErrorMessage(invitesResult.reason)}`
          );
        }

        setStoresLoading(false);
        setInvitationsLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [isAuthenticated, profile, getAccessToken]);

  const handleRefreshProfile = async () => {
    setProfileRefreshing(true);
    setProfileError(null);
    setProfileSuccess(null);
    try {
      const updated = await refreshProfile();
      if (updated) {
        setDraftFullName(null);
        setDraftAvatarUrl(null);
        await loadStoresAndInvitations();
        setProfileSuccess("Profile refreshed from StoreSide API.");
      }
    } catch (error) {
      setProfileError(getApiErrorMessage(error));
    } finally {
      setProfileRefreshing(false);
    }
  };

  const handleSaveProfile = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile) return;

    setProfileError(null);
    setProfileSuccess(null);

    const trimmedName = fullNameInput.trim();
    const trimmedAvatar = avatarUrlInput.trim();

    if (trimmedName.length > 120) {
      setProfileError("Full name must be 120 characters or fewer.");
      return;
    }

    if (trimmedAvatar.length > 512) {
      setProfileError("Avatar URL must be 512 characters or fewer.");
      return;
    }

    if (trimmedAvatar && !isValidHttpUrl(trimmedAvatar)) {
      setProfileError("Avatar URL must start with http:// or https://.");
      return;
    }

    const payload: UpdateProfileInput = {};
    const nextName = trimmedName === "" ? null : trimmedName;
    const nextAvatar = trimmedAvatar === "" ? null : trimmedAvatar;

    if (nextName !== (profile.fullName ?? null)) {
      payload.fullName = nextName;
    }
    if (nextAvatar !== (profile.avatarUrl ?? null)) {
      payload.avatarUrl = nextAvatar;
    }

    if (Object.keys(payload).length === 0) {
      setProfileSuccess("No profile changes to save.");
      return;
    }

    setProfileSaving(true);
    try {
      await updateProfile(payload);
      setDraftFullName(null);
      setDraftAvatarUrl(null);
      setProfileSuccess("Profile updated successfully.");
    } catch (error) {
      setProfileError(getApiErrorMessage(error));
    } finally {
      setProfileSaving(false);
    }
  };

  const handleCreateStore = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreateError(null);
    setStoreNotice(null);

    const trimmedName = newStoreName.trim();
    const normalizedSlug = newStoreSlug.trim().toLowerCase();
    const trimmedDesc = newStoreDesc.trim();
    const normalizedCurrency = newStoreCurrency.trim().toUpperCase();
    const trimmedTimezone = newStoreTimezone.trim();

    if (trimmedName.length < 2 || trimmedName.length > 100) {
      setCreateError("Store name must be between 2 and 100 characters.");
      return;
    }

    if (
      normalizedSlug.length < 3 ||
      normalizedSlug.length > 63 ||
      !STORE_SLUG_REGEX.test(normalizedSlug)
    ) {
      setCreateError(
        "Slug must be 3–63 characters of lowercase letters, numbers, and single hyphens."
      );
      return;
    }

    if (RESERVED_SLUGS.has(normalizedSlug)) {
      setCreateError(`The slug "${normalizedSlug}" is reserved.`);
      return;
    }

    if (!CURRENCY_REGEX.test(normalizedCurrency)) {
      setCreateError("Currency must be a 3-letter ISO code (e.g. INR, USD).");
      return;
    }

    const token = await getAccessToken();
    if (!token) {
      setCreateError("Session expired. Please sign in again.");
      return;
    }

    setCreateSaving(true);
    try {
      const created = await createStore(token, {
        name: trimmedName,
        slug: normalizedSlug,
        ...(trimmedDesc ? { description: trimmedDesc } : {}),
        defaultCurrency: normalizedCurrency,
        ...(trimmedTimezone ? { timezone: trimmedTimezone } : {}),
      });

      setCreateOpen(false);
      setNewStoreName("");
      setNewStoreSlug("");
      setSlugTouched(false);
      setNewStoreDesc("");
      setStoreNotice(`Created store "${created.name}" (${created.slug}).`);
      await Promise.all([refreshProfile(), loadStoresAndInvitations()]);
    } catch (error) {
      setCreateError(getApiErrorMessage(error));
    } finally {
      setCreateSaving(false);
    }
  };

  const openEditStore = async (storeId: string) => {
    setEditStoreError(null);
    const token = await getAccessToken();
    if (!token) return;

    try {
      const fresh = await getStoreById(token, storeId);
      setEditingStoreId(fresh.id);
      setEditStoreName(fresh.name);
      setEditStoreDesc(fresh.description ?? "");
      setEditStoreCurrency(fresh.defaultCurrency);
      setEditStoreTimezone(fresh.timezone);
    } catch (error) {
      setStoresError(getApiErrorMessage(error));
    }
  };

  const handleSaveStore = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingStoreId) return;

    setEditStoreError(null);
    setStoreNotice(null);

    const trimmedName = editStoreName.trim();
    const trimmedDesc = editStoreDesc.trim();
    const normalizedCurrency = editStoreCurrency.trim().toUpperCase();
    const trimmedTimezone = editStoreTimezone.trim();

    if (trimmedName.length < 2 || trimmedName.length > 100) {
      setEditStoreError("Store name must be between 2 and 100 characters.");
      return;
    }
    if (!CURRENCY_REGEX.test(normalizedCurrency)) {
      setEditStoreError("Currency must be a 3-letter ISO code (e.g. INR, USD).");
      return;
    }

    const token = await getAccessToken();
    if (!token) {
      setEditStoreError("Session expired. Please sign in again.");
      return;
    }

    setEditStoreSaving(true);
    try {
      const updated = await updateStoreById(token, editingStoreId, {
        name: trimmedName,
        description: trimmedDesc === "" ? null : trimmedDesc,
        defaultCurrency: normalizedCurrency,
        timezone: trimmedTimezone || "UTC",
      });
      setEditingStoreId(null);
      setStoreNotice(`Updated store "${updated.name}".`);
      await Promise.all([refreshProfile(), loadStoresAndInvitations()]);
    } catch (error) {
      setEditStoreError(getApiErrorMessage(error));
    } finally {
      setEditStoreSaving(false);
    }
  };

  const handleInvitationDecision = async (
    memberId: string,
    decision: "accept" | "decline"
  ) => {
    const token = await getAccessToken();
    if (!token) return;

    setInvitationActionId(memberId);
    setStoresError(null);
    setStoreNotice(null);
    try {
      if (decision === "accept") {
        await acceptMyInvitation(token, memberId);
        setStoreNotice("Invitation accepted. Your store membership is now active.");
      } else {
        await declineMyInvitation(token, memberId);
        setStoreNotice("Invitation declined.");
      }
      await Promise.all([refreshProfile(), loadStoresAndInvitations()]);
    } catch (error) {
      setStoresError(getApiErrorMessage(error));
    } finally {
      setInvitationActionId(null);
    }
  };

  const handleLogout = async () => {
    await signOut();
    router.replace("/login");
  };

  if (isAuthLoading || !isAuthenticated) {
    return (
      <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
        <div
          role="status"
          aria-label="Loading account"
          className="space-y-6"
        >
          <div className="h-10 w-56 animate-pulse rounded-xl bg-surface-muted" />
          <div className="h-64 animate-pulse rounded-3xl border border-linen bg-surface" />
          <div className="h-48 animate-pulse rounded-3xl border border-linen bg-surface" />
        </div>
      </main>
    );
  }

  return (
    <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "My Account" },
        ]}
      />

      <div className="flex flex-col justify-between gap-4 border-b border-linen pb-6 sm:flex-row sm:items-end">
        <div>
          <Badge variant="eco" className="mb-3">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Verified StoreSide Session
          </Badge>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            My Account
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            Manage your synced StoreSide profile, pending invitations, and seller storefronts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefreshProfile}
            disabled={profileRefreshing}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${profileRefreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Refresh
          </Button>
          <Link
            href="/account/orders"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#cfe0d4] bg-surface-sage px-4 text-xs font-semibold text-pine transition-colors hover:bg-[#dce8df]"
          >
            <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
            My Orders
          </Link>
          <Button variant="secondary" size="sm" onClick={handleLogout}>
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Logout
          </Button>
        </div>
      </div>

      {authError ? (
        <div
          role="alert"
          className="mt-6 flex items-start gap-2.5 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{authError}</span>
        </div>
      ) : null}

      <div className="mt-8 grid gap-8 lg:grid-cols-12">
        {/* Profile Card */}
        <section
          aria-labelledby="account-profile-heading"
          className="rounded-3xl border border-linen bg-white p-6 shadow-xs lg:col-span-6"
        >
          <div className="flex items-start justify-between gap-3 border-b border-linen pb-4">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-sage text-pine">
                <User className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2
                  id="account-profile-heading"
                  className="font-display text-xl font-semibold text-ink"
                >
                  Profile Details
                </h2>
                <p className="text-xs text-ink-muted">
                  Synced with NestJS (`GET/PATCH /api/v1/auth/me`)
                </p>
              </div>
            </div>
            {profile ? (
              <div className="flex items-center gap-2">
                {profile.platformRole === "super_admin" ? (
                  <Link
                    href="/admin"
                    className="inline-flex items-center gap-1.5 rounded-full bg-pine px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-pine-hover"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Platform Admin
                  </Link>
                ) : (
                  <Badge variant={profile.isActive ? "eco" : "warm"}>
                    Member
                  </Badge>
                )}
              </div>
            ) : null}
          </div>

          <dl className="mt-4 space-y-2 rounded-2xl border border-linen bg-surface/65 p-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="font-medium text-ink-muted">Verified Email</dt>
              <dd className="font-mono font-medium text-ink">
                {profile?.email ?? user?.email ?? "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="font-medium text-ink-muted">Account ID</dt>
              <dd className="truncate font-mono text-[11px] text-ink-secondary">
                {profile?.id ?? user?.id ?? "—"}
              </dd>
            </div>
          </dl>

          <form onSubmit={handleSaveProfile} noValidate className="mt-5 space-y-4">
            {profileError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-3.5 py-2.5 text-xs font-medium text-[#9a3b29]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{profileError}</span>
              </div>
            ) : null}

            {profileSuccess ? (
              <div
                role="status"
                className="flex items-start gap-2 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-3.5 py-2.5 text-xs font-medium text-pine"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{profileSuccess}</span>
              </div>
            ) : null}

            <div>
              <label
                htmlFor="profile-full-name"
                className="block text-xs font-semibold tracking-wide text-ink uppercase"
              >
                Full name
              </label>
              <Input
                id="profile-full-name"
                type="text"
                maxLength={120}
                value={fullNameInput}
                onChange={(event) => {
                  setDraftFullName(event.target.value);
                  setProfileSuccess(null);
                }}
                placeholder="Add your display name"
                className="mt-1.5"
              />
            </div>

            <div>
              <label
                htmlFor="profile-avatar-url"
                className="block text-xs font-semibold tracking-wide text-ink uppercase"
              >
                Avatar URL
              </label>
              <Input
                id="profile-avatar-url"
                type="url"
                maxLength={512}
                value={avatarUrlInput}
                onChange={(event) => {
                  setDraftAvatarUrl(event.target.value);
                  setProfileSuccess(null);
                }}
                placeholder="https://example.com/avatar.png"
                className="mt-1.5"
              />
            </div>

            <Button
              type="submit"
              variant="primary"
              disabled={profileSaving || !profile}
              className="w-full sm:w-auto"
            >
              {profileSaving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Saving Profile...
                </>
              ) : (
                "Save Profile"
              )}
            </Button>
          </form>
        </section>

        {/* Invitations Card */}
        <section
          aria-labelledby="account-invitations-heading"
          className="rounded-3xl border border-linen bg-white p-6 shadow-xs lg:col-span-6"
        >
          <div className="flex items-center gap-3 border-b border-linen pb-4">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-sage text-pine">
              <Mail className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="account-invitations-heading"
                className="font-display text-xl font-semibold text-ink"
              >
                Pending Store Invitations
              </h2>
              <p className="text-xs text-ink-muted">
                Accept or decline invitations addressed to your account
              </p>
            </div>
          </div>

          <div className="mt-5">
            {invitationsLoading ? (
              <div className="space-y-3">
                <div className="h-20 animate-pulse rounded-2xl bg-surface-muted" />
              </div>
            ) : invitations.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-linen bg-surface/60 p-6 text-center">
                <p className="text-sm font-semibold text-ink">
                  No pending invitations
                </p>
                <p className="mt-1 text-xs text-ink-secondary">
                  When a store owner invites you to collaborate, it will appear here.
                </p>
              </div>
            ) : (
              <ul className="space-y-3">
                {invitations.map((invite) => {
                  const busy = invitationActionId === invite.memberId;
                  return (
                    <li
                      key={invite.memberId}
                      className="rounded-2xl border border-linen bg-surface/55 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-display text-base font-semibold text-ink">
                            {invite.storeName}
                          </p>
                          <p className="font-mono text-xs text-ink-muted">
                            /{invite.storeSlug} · Role: {invite.role}
                          </p>
                        </div>
                        <Badge variant="neutral">{invite.storeStatus}</Badge>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busy}
                          onClick={() =>
                            handleInvitationDecision(invite.memberId, "accept")
                          }
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Accept
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            handleInvitationDecision(invite.memberId, "decline")
                          }
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          Decline
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>

      <AddressBookSection />

      {/* Store Management Section */}
      <section
        id="stores"
        aria-labelledby="account-stores-heading"
        className="mt-8 rounded-3xl border border-linen bg-white p-6 shadow-xs"
      >
        <div className="flex flex-col justify-between gap-4 border-b border-linen pb-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-sage text-pine">
              <Store className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="account-stores-heading"
                className="font-display text-xl font-semibold text-ink"
              >
                Your StoreSide Stores
              </h2>
              <p className="text-xs text-ink-muted">
                Connected to `/api/v1/stores` with server-enforced membership &amp; permissions
              </p>
            </div>
          </div>

          <Button
            variant={createOpen ? "outline" : "primary"}
            size="sm"
            onClick={() => {
              setCreateOpen((open) => !open);
              setCreateError(null);
            }}
          >
            {createOpen ? (
              <>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Cancel
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Create Store
              </>
            )}
          </Button>
        </div>

        {storeNotice ? (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{storeNotice}</span>
          </div>
        ) : null}

        {storesError ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{storesError}</span>
          </div>
        ) : null}

        {createOpen ? (
          <form
            onSubmit={handleCreateStore}
            noValidate
            className="mt-5 space-y-4 rounded-2xl border border-[#cfe0d4] bg-surface/65 p-5"
          >
            <h3 className="font-display text-lg font-semibold text-ink">
              Launch a New Storefront
            </h3>

            {createError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#e6cbc4] bg-[#fdf7f5] px-3.5 py-2.5 text-xs font-medium text-[#9a3b29]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{createError}</span>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="create-store-name"
                  className="block text-xs font-semibold tracking-wide text-ink uppercase"
                >
                  Store name
                </label>
                <Input
                  id="create-store-name"
                  required
                  minLength={2}
                  maxLength={100}
                  value={newStoreName}
                  onChange={(event) => {
                    const value = event.target.value;
                    setNewStoreName(value);
                    if (!slugTouched) {
                      setNewStoreSlug(slugifyStoreName(value));
                    }
                  }}
                  placeholder="Urban Craft Studio"
                  className="mt-1.5"
                />
              </div>

              <div>
                <label
                  htmlFor="create-store-slug"
                  className="block text-xs font-semibold tracking-wide text-ink uppercase"
                >
                  Store slug
                </label>
                <Input
                  id="create-store-slug"
                  required
                  minLength={3}
                  maxLength={63}
                  value={newStoreSlug}
                  onChange={(event) => {
                    setSlugTouched(true);
                    setNewStoreSlug(event.target.value.toLowerCase());
                  }}
                  placeholder="urban-craft"
                  className="mt-1.5 font-mono"
                />
              </div>

              <div>
                <label
                  htmlFor="create-store-currency"
                  className="block text-xs font-semibold tracking-wide text-ink uppercase"
                >
                  Currency (ISO-4217)
                </label>
                <Input
                  id="create-store-currency"
                  maxLength={3}
                  value={newStoreCurrency}
                  onChange={(event) =>
                    setNewStoreCurrency(event.target.value.toUpperCase())
                  }
                  placeholder="INR"
                  className="mt-1.5 font-mono uppercase"
                />
              </div>

              <div>
                <label
                  htmlFor="create-store-timezone"
                  className="block text-xs font-semibold tracking-wide text-ink uppercase"
                >
                  IANA Timezone
                </label>
                <Input
                  id="create-store-timezone"
                  maxLength={64}
                  value={newStoreTimezone}
                  onChange={(event) => setNewStoreTimezone(event.target.value)}
                  placeholder="Asia/Kolkata"
                  className="mt-1.5"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="create-store-desc"
                className="block text-xs font-semibold tracking-wide text-ink uppercase"
              >
                Description <span className="font-normal text-ink-muted">(optional)</span>
              </label>
              <Input
                id="create-store-desc"
                maxLength={500}
                value={newStoreDesc}
                onChange={(event) => setNewStoreDesc(event.target.value)}
                placeholder="Small-batch handmade goods shipped plastic-free."
                className="mt-1.5"
              />
            </div>

            <Button type="submit" variant="primary" disabled={createSaving}>
              {createSaving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Creating Store...
                </>
              ) : (
                "Create Store"
              )}
            </Button>
          </form>
        ) : null}

        <div className="mt-5">
          {storesLoading ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {[1, 2].map((slot) => (
                <div
                  key={slot}
                  className="h-32 animate-pulse rounded-2xl bg-surface-muted"
                />
              ))}
            </div>
          ) : stores.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-linen bg-surface/60 p-8 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-surface-sage text-pine">
                <Building2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-3 font-display text-lg font-semibold text-ink">
                No active stores yet
              </h3>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-ink-secondary">
                Create your first independent storefront above or accept a pending staff invitation.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {stores.map((store) => {
                const canWrite = hasStorePermission(
                  store.myPermissions,
                  "store:write"
                );
                const isEditing = editingStoreId === store.id;

                return (
                  <article
                    key={store.id}
                    className="rounded-2xl border border-linen bg-surface/50 p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-lg font-semibold text-ink">
                          {store.name}
                        </h3>
                        <p className="font-mono text-xs text-ink-muted">
                          /{store.slug} · {store.defaultCurrency} · {store.timezone}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="eco">{store.myRole}</Badge>
                        <Badge variant="neutral">{store.status}</Badge>
                      </div>
                    </div>

                    {store.description ? (
                      <p className="mt-2.5 text-sm text-ink-secondary">
                        {store.description}
                      </p>
                    ) : null}

                    {store.subscription ? (
                      <p className="mt-2 text-xs text-ink-muted">
                        Plan: <span className="font-semibold text-pine">{store.subscription.planName}</span> ({store.subscription.status})
                      </p>
                    ) : null}

                    <div className="mt-4 flex flex-wrap gap-2 border-t border-linen pt-3">
                      <Link
                        href={`/dashboard?storeId=${encodeURIComponent(store.id)}`}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#cfe0d4] bg-surface-sage px-3.5 text-xs font-semibold text-pine transition-colors hover:bg-[#dce8df]"
                      >
                        <Package className="h-3.5 w-3.5" aria-hidden="true" />
                        Manage Catalog
                      </Link>
                      {canWrite && !isEditing ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditStore(store.id)}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit Store Settings
                        </Button>
                      ) : null}
                    </div>

                    {isEditing ? (
                      <form
                        onSubmit={handleSaveStore}
                        noValidate
                        className="mt-4 space-y-3 border-t border-linen pt-4"
                      >
                        {editStoreError ? (
                          <div
                            role="alert"
                            className="rounded-xl border border-[#e6cbc4] bg-[#fdf7f5] px-3 py-2 text-xs font-medium text-[#9a3b29]"
                          >
                            {editStoreError}
                          </div>
                        ) : null}

                        <div>
                          <label
                            htmlFor={`edit-name-${store.id}`}
                            className="block text-[11px] font-semibold text-ink uppercase"
                          >
                            Name
                          </label>
                          <Input
                            id={`edit-name-${store.id}`}
                            value={editStoreName}
                            onChange={(e) => setEditStoreName(e.target.value)}
                            className="mt-1 h-9"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`edit-desc-${store.id}`}
                            className="block text-[11px] font-semibold text-ink uppercase"
                          >
                            Description
                          </label>
                          <Input
                            id={`edit-desc-${store.id}`}
                            value={editStoreDesc}
                            onChange={(e) => setEditStoreDesc(e.target.value)}
                            className="mt-1 h-9"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label
                              htmlFor={`edit-curr-${store.id}`}
                              className="block text-[11px] font-semibold text-ink uppercase"
                            >
                              Currency
                            </label>
                            <Input
                              id={`edit-curr-${store.id}`}
                              maxLength={3}
                              value={editStoreCurrency}
                              onChange={(e) =>
                                setEditStoreCurrency(e.target.value.toUpperCase())
                              }
                              className="mt-1 h-9 font-mono uppercase"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`edit-tz-${store.id}`}
                              className="block text-[11px] font-semibold text-ink uppercase"
                            >
                              Timezone
                            </label>
                            <Input
                              id={`edit-tz-${store.id}`}
                              value={editStoreTimezone}
                              onChange={(e) => setEditStoreTimezone(e.target.value)}
                              className="mt-1 h-9"
                            />
                          </div>
                        </div>

                        <div className="flex gap-2">
                          <Button
                            type="submit"
                            size="sm"
                            disabled={editStoreSaving}
                          >
                            {editStoreSaving ? "Saving..." : "Save Store"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingStoreId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </form>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
