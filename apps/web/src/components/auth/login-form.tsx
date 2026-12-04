"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  Mail,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { sanitizeRedirectPath } from "@/lib/redirect";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    isAuthenticated,
    isLoading: isAuthLoading,
    isConfigured,
    authError,
    clearAuthError,
    syncSession,
  } = useAuth();

  const nextPath = React.useMemo(
    () => sanitizeRedirectPath(searchParams.get("next"), "/account"),
    [searchParams]
  );

  const [mode, setMode] = React.useState<"login" | "forgot">("login");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [resetSuccessMessage, setResetSuccessMessage] = React.useState<
    string | null
  >(null);

  React.useEffect(() => {
    if (!isAuthLoading && isAuthenticated) {
      router.replace(nextPath);
    }
  }, [isAuthenticated, isAuthLoading, nextPath, router]);

  const handleLoginSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearAuthError();
    setFormError(null);

    if (!isConfigured) {
      setFormError(
        "Supabase authentication is not configured in apps/web/.env.local."
      );
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setFormError("Please enter a valid email address.");
      return;
    }

    if (!password) {
      setFormError("Please enter your password.");
      return;
    }

    setSubmitting(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });

      if (error || !data.session || !data.user) {
        setFormError(error?.message ?? "Invalid email or password.");
        return;
      }

      const profile = await syncSession(
        data.session.access_token,
        data.user.id
      );
      if (!profile) {
        return;
      }

      router.replace(nextPath);
    } catch {
      setFormError("Unable to sign in right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    clearAuthError();
    setFormError(null);
    setResetSuccessMessage(null);

    if (!isConfigured) {
      setFormError(
        "Supabase authentication is not configured in apps/web/.env.local."
      );
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setFormError("Please enter a valid email address.");
      return;
    }

    setSubmitting(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const redirectTo = `${window.location.origin}/reset-password`;
      await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo,
      });
      // Non-enumerating confirmation regardless of whether the address is registered
      setResetSuccessMessage(
        "If an account exists for that email address, a password reset link has been sent."
      );
    } catch {
      setFormError(
        "Unable to send a password reset email right now. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = formError ?? authError;

  if (mode === "forgot") {
    return (
      <form onSubmit={handleForgotSubmit} noValidate className="space-y-4">
        {displayError ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{displayError}</span>
          </div>
        ) : null}

        {resetSuccessMessage ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-2xl border border-[#cfe0d4] bg-surface-sage px-4 py-3 text-xs font-medium text-pine"
          >
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{resetSuccessMessage}</span>
          </div>
        ) : null}

        <div>
          <label
            htmlFor="reset-request-email"
            className="block text-xs font-semibold tracking-wide text-ink uppercase"
          >
            Account email address
          </label>
          <Input
            id="reset-request-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="you@example.com"
            className="mt-1.5"
          />
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={submitting}
          className="w-full"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Sending reset link...
            </>
          ) : (
            <>
              <Mail className="h-4 w-4" aria-hidden="true" />
              Send Password Reset Link
            </>
          )}
        </Button>

        <button
          type="button"
          onClick={() => {
            setMode("login");
            setFormError(null);
            setResetSuccessMessage(null);
          }}
          className="inline-flex w-full items-center justify-center gap-1.5 py-2 text-xs font-semibold text-ink-secondary transition-colors hover:text-pine cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Sign In
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
      {displayError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-[#e6cbc4] bg-[#fdf7f5] px-4 py-3 text-xs font-medium text-[#9a3b29]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{displayError}</span>
        </div>
      ) : null}

      <div>
        <label
          htmlFor="login-email"
          className="block text-xs font-semibold tracking-wide text-ink uppercase"
        >
          Email address
        </label>
        <Input
          id="login-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            if (formError) setFormError(null);
          }}
          placeholder="you@example.com"
          className="mt-1.5"
        />
      </div>

      <div>
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="login-password"
            className="block text-xs font-semibold tracking-wide text-ink uppercase"
          >
            Password
          </label>
          <button
            type="button"
            onClick={() => {
              setMode("forgot");
              setFormError(null);
              setResetSuccessMessage(null);
            }}
            className="text-xs font-semibold text-pine hover:underline cursor-pointer"
          >
            Forgot password?
          </button>
        </div>
        <div className="relative mt-1.5">
          <Input
            id="login-password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="Enter your password"
            className="pr-11"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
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

      <Button
        type="submit"
        variant="primary"
        size="lg"
        disabled={submitting || isAuthLoading}
        className="w-full"
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Signing in...
          </>
        ) : (
          <>
            <LogIn className="h-4 w-4" aria-hidden="true" />
            Sign In
          </>
        )}
      </Button>
    </form>
  );
}
