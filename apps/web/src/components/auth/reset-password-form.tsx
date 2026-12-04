"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isConfigured, refreshProfile } = useAuth();

  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(
    null
  );

  React.useEffect(() => {
    if (!isConfigured) {
      return;
    }

    let active = true;
    const supabase = getSupabaseBrowserClient();
    const code = searchParams.get("code");

    void Promise.resolve().then(async () => {
      if (!active) return;
      try {
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (!active) return;
          if (error) {
            setFormError(
              "Password reset link is invalid or has expired. Please request a new reset email."
            );
            setReady(true);
            return;
          }
        }
        const { data } = await supabase.auth.getSession();
        if (!active) return;
        if (!data.session) {
          setFormError(
            "Open this page directly from your Supabase password reset email link to choose a new password."
          );
        }
      } catch {
        if (active) {
          setFormError("Unable to verify recovery session right now.");
        }
      } finally {
        if (active) {
          setReady(true);
        }
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (!active) return;
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") {
        setFormError(null);
        setReady(true);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [isConfigured, searchParams]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setSuccessMessage(null);

    if (!isConfigured) {
      setFormError(
        "Supabase authentication is not configured in apps/web/.env.local."
      );
      return;
    }

    if (password.length < 8) {
      setFormError("New password must be at least 8 characters long.");
      return;
    }

    if (password !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setFormError(error.message);
        return;
      }

      await refreshProfile();
      setSuccessMessage("Password updated successfully. Redirecting...");
      window.setTimeout(() => {
        router.replace("/account");
      }, 900);
    } catch {
      setFormError("Unable to update password right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!ready) {
    return (
      <div className="space-y-4">
        <div className="h-11 animate-pulse rounded-xl bg-surface-muted" />
        <div className="h-11 animate-pulse rounded-xl bg-surface-muted" />
        <div className="h-12 animate-pulse rounded-full bg-surface-muted" />
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      {successMessage ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
        >
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{successMessage}</span>
        </div>
      ) : null}

      <div>
        <label
          htmlFor="new-password"
          className="block text-xs font-semibold tracking-wide text-ink uppercase"
        >
          New password
        </label>
        <div className="relative mt-1.5">
          <Input
            id="new-password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            required
            minLength={8}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="At least 8 characters"
            className="pr-11"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute inset-y-0 right-1.5 my-auto inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <div>
        <label
          htmlFor="confirm-new-password"
          className="block text-xs font-semibold tracking-wide text-ink uppercase"
        >
          Confirm new password
        </label>
        <Input
          id="confirm-new-password"
          name="confirmPassword"
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          required
          minLength={8}
          value={confirmPassword}
          onChange={(event) => {
            setConfirmPassword(event.target.value);
            if (formError) setFormError(null);
          }}
          placeholder="Re-enter your new password"
          className="mt-1.5"
        />
      </div>

      <Button
        type="submit"
        variant="primary"
        size="lg"
        disabled={submitting || Boolean(successMessage)}
        className="w-full"
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Updating password...
          </>
        ) : (
          <>
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            Update Password
          </>
        )}
      </Button>

      <div className="text-center">
        <Link
          href="/login"
          className="text-xs font-semibold text-ink-secondary hover:text-pine hover:underline"
        >
          Return to Sign In
        </Link>
      </div>
    </form>
  );
}
