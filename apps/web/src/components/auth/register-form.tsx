"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  UserPlus,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { sanitizeRedirectPath } from "@/lib/redirect";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    isAuthenticated,
    isLoading: isAuthLoading,
    isConfigured,
    clearAuthError,
    syncSession,
  } = useAuth();

  const nextPath = React.useMemo(
    () => sanitizeRedirectPath(searchParams.get("next"), "/account"),
    [searchParams]
  );

  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [confirmationMessage, setConfirmationMessage] = React.useState<
    string | null
  >(null);

  React.useEffect(() => {
    if (!isAuthLoading && isAuthenticated) {
      router.replace(nextPath);
    }
  }, [isAuthenticated, isAuthLoading, nextPath, router]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearAuthError();
    setFormError(null);
    setConfirmationMessage(null);

    if (!isConfigured) {
      setFormError(
        "Supabase authentication is not configured in apps/web/.env.local."
      );
      return;
    }

    const trimmedName = fullName.trim();
    if (trimmedName.length > 120) {
      setFormError("Full name must be 120 characters or fewer.");
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setFormError("Please enter a valid email address.");
      return;
    }

    if (password.length < 8) {
      setFormError("Password must be at least 8 characters long.");
      return;
    }

    if (password !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data, error } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: trimmedName ? { full_name: trimmedName } : undefined,
        },
      });

      if (error) {
        setFormError(error.message);
        return;
      }

      if (data.session && data.user) {
        const profile = await syncSession(
          data.session.access_token,
          data.user.id,
          trimmedName ? { fullName: trimmedName } : {}
        );
        if (profile) {
          router.replace(nextPath);
        }
        return;
      }

      setConfirmationMessage(
        `Account created for ${normalizedEmail}. Check your inbox to confirm your email address, then sign in.`
      );
    } catch {
      setFormError("Unable to complete registration right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmationMessage) {
    return (
      <div
        role="status"
        className="space-y-4 rounded-2xl border border-[#b9d6c1] bg-surface-sage p-5"
      >
        <div className="flex items-start gap-3">
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0 text-pine"
            aria-hidden="true"
          />
          <div>
            <h2 className="font-display text-lg font-semibold text-ink">
              Confirm your email
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
              {confirmationMessage}
            </p>
          </div>
        </div>
        <Link
          href="/login"
          className="inline-flex h-10 w-full items-center justify-center rounded-full bg-pine px-5 text-xs font-semibold text-white transition-colors hover:bg-pine-hover"
        >
          Go to Sign In
        </Link>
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

      <div>
        <label
          htmlFor="register-full-name"
          className="block text-xs font-semibold tracking-wide text-ink uppercase"
        >
          Full name <span className="font-normal text-ink-muted">(optional)</span>
        </label>
        <Input
          id="register-full-name"
          name="fullName"
          type="text"
          autoComplete="name"
          maxLength={120}
          value={fullName}
          onChange={(event) => {
            setFullName(event.target.value);
            if (formError) setFormError(null);
          }}
          placeholder="Your name"
          className="mt-1.5"
        />
      </div>

      <div>
        <label
          htmlFor="register-email"
          className="block text-xs font-semibold tracking-wide text-ink uppercase"
        >
          Email address
        </label>
        <Input
          id="register-email"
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
        <label
          htmlFor="register-password"
          className="block text-xs font-semibold tracking-wide text-ink uppercase"
        >
          Password
        </label>
        <div className="relative mt-1.5">
          <Input
            id="register-password"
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

      <div>
        <label
          htmlFor="register-confirm-password"
          className="block text-xs font-semibold tracking-wide text-ink uppercase"
        >
          Confirm password
        </label>
        <div className="relative mt-1.5">
          <Input
            id="register-confirm-password"
            name="confirmPassword"
            type={showConfirmPassword ? "text" : "password"}
            autoComplete="new-password"
            required
            minLength={8}
            value={confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="Re-enter your password"
            className="pr-11"
          />
          <button
            type="button"
            onClick={() => setShowConfirmPassword((prev) => !prev)}
            aria-label={
              showConfirmPassword
                ? "Hide confirmation password"
                : "Show confirmation password"
            }
            aria-pressed={showConfirmPassword}
            className="absolute inset-y-0 right-1.5 my-auto inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
          >
            {showConfirmPassword ? (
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
            Creating account...
          </>
        ) : (
          <>
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Create Account
          </>
        )}
      </Button>
    </form>
  );
}
