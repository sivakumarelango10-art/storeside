"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getAdminApiErrorMessage } from "@/lib/api-client";
import {
  inviteStoreStaff,
  listStoreStaff,
  removeStoreStaffMember,
  updateStoreStaffMember,
} from "@/lib/api/staff";
import type { StaffMember, StoreRole } from "@/types/api";

interface SellerStaffPanelProps {
  storeId: string;
  storeName: string;
  currentUserId: string;
  canReadStaff: boolean;
  canWriteStaff: boolean;
  getAccessToken: () => Promise<string | null>;
}

export function SellerStaffPanel({
  storeId,
  storeName,
  currentUserId,
  canReadStaff,
  canWriteStaff,
  getAccessToken,
}: SellerStaffPanelProps) {
  const [members, setMembers] = React.useState<StaffMember[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<"manager" | "staff">(
    "staff"
  );
  const [inviting, setInviting] = React.useState(false);
  const [busyMemberId, setBusyMemberId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!storeId || !canReadStaff) return;
    let active = true;
    const controller = new AbortController();

    void Promise.resolve().then(async () => {
      const token = await getAccessToken();
      if (!active || !token) return;
      setLoading(true);
      setErrorMessage(null);
      try {
        const res = await listStoreStaff(
          token,
          storeId,
          { page: 1, limit: 50 },
          controller.signal
        );
        if (!active) return;
        setMembers(res.items);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (active) {
          setErrorMessage(getAdminApiErrorMessage(error));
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
  }, [storeId, canReadStaff, reloadNonce, getAccessToken]);

  const handleInvite = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canWriteStaff || inviting) return;
    const trimmedEmail = inviteEmail.trim();
    if (!trimmedEmail) {
      setErrorMessage("Please enter an email address for the staff invitation.");
      return;
    }

    const token = await getAccessToken();
    if (!token) return;

    setInviting(true);
    setErrorMessage(null);
    setNotice(null);
    try {
      const created = await inviteStoreStaff(token, storeId, {
        email: trimmedEmail,
        role: inviteRole,
      });
      setInviteEmail("");
      setNotice(`Invitation sent to ${created.user.email} (${created.role}).`);
      setReloadNonce((n) => n + 1);
    } catch (error) {
      setErrorMessage(getAdminApiErrorMessage(error));
    } finally {
      setInviting(false);
    }
  };

  const handleRoleOrStatusUpdate = async (
    member: StaffMember,
    updates: { role?: StoreRole; status?: "active" | "suspended" }
  ) => {
    if (!canWriteStaff) return;
    const token = await getAccessToken();
    if (!token) return;

    setBusyMemberId(member.id);
    setErrorMessage(null);
    setNotice(null);
    try {
      const updated = await updateStoreStaffMember(
        token,
        storeId,
        member.id,
        updates
      );
      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? updated : m))
      );
      setNotice(`Updated access for ${updated.user.email}.`);
    } catch (error) {
      setErrorMessage(getAdminApiErrorMessage(error));
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleRemove = async (member: StaffMember) => {
    if (!canWriteStaff) return;
    const token = await getAccessToken();
    if (!token) return;

    setBusyMemberId(member.id);
    setErrorMessage(null);
    setNotice(null);
    try {
      const result = await removeStoreStaffMember(token, storeId, member.id);
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      setNotice(
        result.revokedInvitation
          ? `Revoked invitation for ${member.user.email}.`
          : `Removed ${member.user.email} from ${storeName}.`
      );
    } catch (error) {
      setErrorMessage(getAdminApiErrorMessage(error));
    } finally {
      setBusyMemberId(null);
    }
  };

  if (!canReadStaff) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] p-6 text-sm text-[#9a3b29]"
      >
        Your role in {storeName} does not include staff read permissions.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {notice ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {errorMessage}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : null}

      {canWriteStaff ? (
        <section className="rounded-3xl border border-linen bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2 border-b border-linen pb-4">
            <UserPlus className="h-5 w-5 text-pine" aria-hidden="true" />
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">
                Invite Team Member
              </h2>
              <p className="text-xs text-ink-muted">
                Invite an existing registered StoreSide user by email to collaborate on {storeName}.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleInvite}
            noValidate
            className="mt-4 grid gap-3 sm:grid-cols-12"
          >
            <div className="sm:col-span-6">
              <Input
                type="email"
                required
                placeholder="teammate@example.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                aria-label="Staff email address"
              />
            </div>
            <div className="sm:col-span-3">
              <select
                value={inviteRole}
                onChange={(e) =>
                  setInviteRole(e.target.value as "manager" | "staff")
                }
                aria-label="Staff role"
                className="h-11 w-full rounded-xl border border-linen bg-white px-4 text-sm text-ink"
              >
                <option value="staff">Staff</option>
                <option value="manager">Manager</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <Button
                type="submit"
                disabled={inviting}
                className="w-full justify-center"
              >
                {inviting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                )}
                Send Invite
              </Button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="rounded-3xl border border-linen bg-white p-6 shadow-xs">
        <div className="flex items-center gap-2 border-b border-linen pb-4">
          <Users className="h-5 w-5 text-pine" aria-hidden="true" />
          <h2 className="font-display text-xl font-semibold text-ink">
            Store Team ({members.length})
          </h2>
        </div>

        {loading ? (
          <div className="mt-4 space-y-3">
            {[1, 2, 3].map((slot) => (
              <div
                key={slot}
                className="h-16 animate-pulse rounded-2xl border border-linen bg-surface/50"
              />
            ))}
          </div>
        ) : members.length === 0 ? (
          <p className="mt-4 text-sm text-ink-muted">
            No store team members found.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-linen">
            {members.map((member) => {
              const isSelf = member.userId === currentUserId;
              const isOwner = member.role === "owner";
              const canEditMember = canWriteStaff && !isOwner && !isSelf;

              return (
                <li
                  key={member.id}
                  className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-ink">
                        {member.user.fullName || member.user.email}
                      </span>
                      <Badge
                        variant={
                          isOwner
                            ? "eco"
                            : member.status === "suspended"
                              ? "warm"
                              : "neutral"
                        }
                      >
                        <Shield className="mr-1 h-3 w-3" aria-hidden="true" />
                        {member.role}
                      </Badge>
                      <Badge
                        variant={
                          member.status === "active"
                            ? "eco"
                            : member.status === "invited"
                              ? "neutral"
                              : "warm"
                        }
                      >
                        {member.status}
                      </Badge>
                      {isSelf ? (
                        <span className="text-[11px] font-medium text-pine">
                          (You)
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {member.user.email} · {member.effectivePermissions.length}{" "}
                      effective permission(s)
                    </p>
                  </div>

                  {canEditMember ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Change role for ${member.user.email}`}
                        value={member.role}
                        disabled={busyMemberId === member.id}
                        onChange={(e) =>
                          void handleRoleOrStatusUpdate(member, {
                            role: e.target.value as StoreRole,
                          })
                        }
                        className="h-9 rounded-xl border border-linen bg-white px-3 text-xs font-medium text-ink"
                      >
                        <option value="staff">Staff</option>
                        <option value="manager">Manager</option>
                      </select>

                      {member.status !== "invited" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyMemberId === member.id}
                          onClick={() =>
                            void handleRoleOrStatusUpdate(member, {
                              status:
                                member.status === "active"
                                  ? "suspended"
                                  : "active",
                            })
                          }
                        >
                          {member.status === "active" ? "Suspend" : "Activate"}
                        </Button>
                      ) : null}

                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyMemberId === member.id}
                        onClick={() => void handleRemove(member)}
                        aria-label={`Remove ${member.user.email}`}
                        className="border-[#e6cbc4] text-[#9a3b29] hover:bg-[#fdf7f5]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {member.status === "invited" ? "Revoke" : "Remove"}
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
