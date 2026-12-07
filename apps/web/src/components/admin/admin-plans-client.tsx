"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Layers, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { AdminShell } from "@/components/admin/admin-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getAdminApiErrorMessage as getApiErrorMessage } from "@/lib/api-client";
import {
  createAdminPlan,
  listAdminPlans,
  updateAdminPlan,
} from "@/lib/api/admin";
import { formatCurrency } from "@/lib/format";
import type { AdminEntitlementInput, AdminPlan } from "@/types/api";

interface PlanFormState {
  id: string | null;
  code: string;
  name: string;
  description: string;
  priceMonthly: string;
  priceYearly: string;
  currency: string;
  isActive: boolean;
  entitlements: Array<{
    key: string;
    limitValue: string;
    featureEnabled: boolean;
  }>;
}

const EMPTY_PLAN_FORM: PlanFormState = {
  id: null,
  code: "",
  name: "",
  description: "",
  priceMonthly: "0",
  priceYearly: "",
  currency: "INR",
  isActive: true,
  entitlements: [
    { key: "max_products", limitValue: "25", featureEnabled: true },
    { key: "max_staff", limitValue: "2", featureEnabled: true },
  ],
};

function mapPlanToForm(plan: AdminPlan): PlanFormState {
  return {
    id: plan.id,
    code: plan.code,
    name: plan.name,
    description: plan.description ?? "",
    priceMonthly: String(plan.priceMonthly),
    priceYearly: plan.priceYearly !== null ? String(plan.priceYearly) : "",
    currency: plan.currency,
    isActive: plan.isActive,
    entitlements: plan.entitlements.map((ent) => ({
      key: ent.key,
      limitValue: ent.limitValue !== null ? String(ent.limitValue) : "",
      featureEnabled: ent.featureEnabled,
    })),
  };
}

export function AdminPlansClient() {
  const { isAuthenticated, profile, getAccessToken } = useAuth();
  const [plans, setPlans] = React.useState<AdminPlan[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [formOpen, setFormOpen] = React.useState(false);
  const [formState, setFormState] = React.useState<PlanFormState>(EMPTY_PLAN_FORM);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!isAuthenticated || profile?.platformRole !== "super_admin") {
      return;
    }
    let active = true;
    const controller = new AbortController();

    void Promise.resolve().then(async () => {
      if (!active) return;
      const token = await getAccessToken();
      if (!active || !token) return;
      setLoading(true);
      setErrorMessage(null);
      try {
        const res = await listAdminPlans(token, controller.signal);
        if (!active) return;
        setPlans(res);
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
  }, [isAuthenticated, profile?.platformRole, getAccessToken, reloadNonce]);

  const handleSavePlan = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const token = await getAccessToken();
    if (!token) {
      setErrorMessage("Session expired. Please sign in again.");
      return;
    }

    const monthly = Number(formState.priceMonthly);
    if (!Number.isFinite(monthly) || monthly < 0) {
      setErrorMessage("Monthly price must be 0 or greater.");
      return;
    }
    const yearly =
      formState.priceYearly.trim() === "" ? null : Number(formState.priceYearly);
    if (yearly !== null && (!Number.isFinite(yearly) || yearly < 0)) {
      setErrorMessage("Yearly price must be empty or 0 or greater.");
      return;
    }

    const entitlementsPayload: AdminEntitlementInput[] = [];
    for (const row of formState.entitlements) {
      const key = row.key.trim().toLowerCase();
      if (!key) continue;
      const parsedLimit =
        row.limitValue.trim() === "" ? null : Number(row.limitValue);
      if (parsedLimit !== null && (!Number.isInteger(parsedLimit) || parsedLimit < 0)) {
        setErrorMessage(
          `Entitlement "${key}" limit value must be a non-negative integer or blank.`
        );
        return;
      }
      entitlementsPayload.push({
        key,
        limitValue: parsedLimit,
        featureEnabled: row.featureEnabled,
      });
    }

    setSaving(true);
    setErrorMessage(null);
    setNoticeMessage(null);
    try {
      if (formState.id) {
        await updateAdminPlan(token, formState.id, {
          name: formState.name.trim(),
          description: formState.description.trim() || null,
          priceMonthly: monthly,
          priceYearly: yearly,
          currency: formState.currency.trim().toUpperCase(),
          isActive: formState.isActive,
          entitlements: entitlementsPayload,
        });
        setNoticeMessage(`Updated plan "${formState.name.trim()}".`);
      } else {
        await createAdminPlan(token, {
          code: formState.code.trim().toLowerCase(),
          name: formState.name.trim(),
          description: formState.description.trim() || null,
          priceMonthly: monthly,
          priceYearly: yearly,
          currency: formState.currency.trim().toUpperCase(),
          isActive: formState.isActive,
          entitlements: entitlementsPayload,
        });
        setNoticeMessage(`Created plan "${formState.name.trim()}".`);
      }
      setFormOpen(false);
      setReloadNonce((n) => n + 1);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminShell
      title="SaaS Plans & Entitlements"
      description="Configure subscription tiers, pricing, and store feature limits (`starter` cannot be deactivated)."
      breadcrumbs={[
        { label: "Home", href: "/" },
        { label: "Platform Admin", href: "/admin" },
        { label: "Plans" },
      ]}
      headerActions={
        <Button
          type="button"
          size="sm"
          onClick={() => {
            setFormState(EMPTY_PLAN_FORM);
            setErrorMessage(null);
            setFormOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New Plan
        </Button>
      }
    >
      <div className="space-y-6">
        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {noticeMessage ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{noticeMessage}</span>
          </div>
        ) : null}

        {formOpen ? (
          <form
            onSubmit={handleSavePlan}
            className="rounded-3xl border border-[#cfe0d4] bg-white p-6 shadow-xs"
          >
            <div className="flex items-center justify-between border-b border-linen pb-4">
              <h2 className="font-display text-xl font-semibold text-ink">
                {formState.id ? `Edit Plan: ${formState.code}` : "Create SaaS Plan"}
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setFormOpen(false)}
              >
                Close
              </Button>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="plan-code"
                  className="block text-xs font-semibold text-ink uppercase"
                >
                  Plan Code
                </label>
                <Input
                  id="plan-code"
                  required
                  disabled={Boolean(formState.id)}
                  value={formState.code}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, code: e.target.value }))
                  }
                  placeholder="e.g. enterprise_plus"
                  className="mt-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="plan-name"
                  className="block text-xs font-semibold text-ink uppercase"
                >
                  Display Name
                </label>
                <Input
                  id="plan-name"
                  required
                  value={formState.name}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, name: e.target.value }))
                  }
                  placeholder="e.g. Enterprise Plus"
                  className="mt-1.5 text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="plan-monthly"
                  className="block text-xs font-semibold text-ink uppercase"
                >
                  Monthly Price
                </label>
                <Input
                  id="plan-monthly"
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={formState.priceMonthly}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, priceMonthly: e.target.value }))
                  }
                  className="mt-1.5 text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="plan-yearly"
                  className="block text-xs font-semibold text-ink uppercase"
                >
                  Yearly Price (optional)
                </label>
                <Input
                  id="plan-yearly"
                  type="number"
                  min={0}
                  step="0.01"
                  value={formState.priceYearly}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, priceYearly: e.target.value }))
                  }
                  className="mt-1.5 text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="plan-currency"
                  className="block text-xs font-semibold text-ink uppercase"
                >
                  Currency (ISO 3-letter)
                </label>
                <Input
                  id="plan-currency"
                  maxLength={3}
                  required
                  value={formState.currency}
                  onChange={(e) =>
                    setFormState((s) => ({
                      ...s,
                      currency: e.target.value.toUpperCase(),
                    }))
                  }
                  className="mt-1.5 font-mono text-xs uppercase"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
                  <input
                    type="checkbox"
                    checked={formState.isActive}
                    disabled={formState.code === "starter"}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, isActive: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-linen accent-pine"
                  />
                  Active plan (available for assignment)
                </label>
              </div>
            </div>

            <div className="mt-4">
              <label
                htmlFor="plan-desc"
                className="block text-xs font-semibold text-ink uppercase"
              >
                Description
              </label>
              <Input
                id="plan-desc"
                value={formState.description}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, description: e.target.value }))
                }
                placeholder="Summary of features and quota limits"
                className="mt-1.5 text-xs"
              />
            </div>

            <div className="mt-5 border-t border-linen pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink uppercase">
                  Entitlements
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setFormState((s) => ({
                      ...s,
                      entitlements: [
                        ...s.entitlements,
                        { key: "", limitValue: "", featureEnabled: true },
                      ],
                    }))
                  }
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Entitlement
                </Button>
              </div>

              <div className="mt-3 space-y-2.5">
                {formState.entitlements.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid gap-2 rounded-2xl border border-linen bg-surface/50 p-3 sm:grid-cols-[1.4fr_1fr_auto_auto] sm:items-center"
                  >
                    <Input
                      value={row.key}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          entitlements: s.entitlements.map((item, i) =>
                            i === idx ? { ...item, key: e.target.value } : item
                          ),
                        }))
                      }
                      placeholder="key e.g. max_products"
                      className="h-9 font-mono text-xs"
                    />
                    <Input
                      type="number"
                      min={0}
                      value={row.limitValue}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          entitlements: s.entitlements.map((item, i) =>
                            i === idx
                              ? { ...item, limitValue: e.target.value }
                              : item
                          ),
                        }))
                      }
                      placeholder="limit (optional)"
                      className="h-9 text-xs"
                    />
                    <label className="inline-flex cursor-pointer items-center gap-1.5 px-2 text-xs text-ink">
                      <input
                        type="checkbox"
                        checked={row.featureEnabled}
                        onChange={(e) =>
                          setFormState((s) => ({
                            ...s,
                            entitlements: s.entitlements.map((item, i) =>
                              i === idx
                                ? { ...item, featureEnabled: e.target.checked }
                                : item
                            ),
                          }))
                        }
                        className="h-4 w-4 accent-pine"
                      />
                      Enabled
                    </label>
                    <button
                      type="button"
                      aria-label="Remove entitlement row"
                      onClick={() =>
                        setFormState((s) => ({
                          ...s,
                          entitlements: s.entitlements.filter(
                            (_, i) => i !== idx
                          ),
                        }))
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-muted hover:bg-white hover:text-[#9a3b29]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Saving..." : formState.id ? "Save Changes" : "Create Plan"}
              </Button>
            </div>
          </form>
        ) : null}

        {loading ? (
          <div className="grid gap-4 md:grid-cols-3">
            {[1, 2, 3].map((slot) => (
              <div
                key={slot}
                className="h-56 animate-pulse rounded-3xl border border-linen bg-white"
              />
            ))}
          </div>
        ) : plans.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-linen bg-white p-10 text-center">
            <Layers className="mx-auto h-8 w-8 text-ink-muted" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-ink">No plans found</p>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {plans.map((plan) => (
              <article
                key={plan.id}
                className="flex flex-col justify-between rounded-3xl border border-linen bg-white p-6"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="font-display text-xl font-semibold text-ink">
                        {plan.name}
                      </h2>
                      <p className="font-mono text-xs text-ink-muted">
                        code: {plan.code}
                      </p>
                    </div>
                    <Badge variant={plan.isActive ? "eco" : "neutral"}>
                      {plan.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </div>

                  <p className="mt-3 font-display text-2xl font-semibold text-pine">
                    {formatCurrency(plan.priceMonthly, plan.currency)}
                    <span className="text-xs font-normal text-ink-muted">
                      {" "}
                      / month
                    </span>
                  </p>
                  {plan.priceYearly !== null ? (
                    <p className="text-xs text-ink-muted">
                      {formatCurrency(plan.priceYearly, plan.currency)} / year
                    </p>
                  ) : null}

                  {plan.description ? (
                    <p className="mt-3 text-xs leading-relaxed text-ink-secondary">
                      {plan.description}
                    </p>
                  ) : null}

                  <div className="mt-4 space-y-1.5 border-t border-linen pt-4">
                    <p className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">
                      Entitlements
                    </p>
                    {plan.entitlements.length === 0 ? (
                      <p className="text-xs text-ink-muted">None configured</p>
                    ) : (
                      <ul className="space-y-1 text-xs">
                        {plan.entitlements.map((ent) => (
                          <li
                            key={ent.id}
                            className="flex items-center justify-between"
                          >
                            <span className="font-mono text-ink-secondary">
                              {ent.key}
                            </span>
                            <span className="font-semibold text-ink">
                              {ent.limitValue !== null
                                ? `${ent.limitValue} (${ent.featureEnabled ? "on" : "off"})`
                                : ent.featureEnabled
                                  ? "Enabled"
                                  : "Disabled"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-linen pt-4 text-xs">
                  <span className="text-ink-muted">
                    {plan.activeSubscriptionCount} active /{" "}
                    {plan.totalSubscriptionCount} total subs
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setFormState(mapPlanToForm(plan));
                      setErrorMessage(null);
                      setFormOpen(true);
                    }}
                  >
                    Edit Plan
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
