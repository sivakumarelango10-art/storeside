"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { validateLoginForm } from "@/lib/account";
import type { LoginFormValues } from "@/types/account";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/auth/password-input";

/** Frontend-only customer login demonstration form (no password storage or fake auth). */
export function LoginFormClient() {
  const [values, setValues] = React.useState<LoginFormValues>({
    email: "",
    password: "",
    rememberMe: false,
  });
  const [errors, setErrors] = React.useState<
    Partial<Record<keyof LoginFormValues, string>>
  >({});
  const [submittedDemoEmail, setSubmittedDemoEmail] = React.useState<
    string | null
  >(null);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateLoginForm(values);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      setSubmittedDemoEmail(null);
      return;
    }
    setErrors({});
    setSubmittedDemoEmail(values.email.trim());
    setValues((prev) => ({ ...prev, password: "" }));
  };

  return (
    <div className="space-y-5">
      {submittedDemoEmail ? (
        <div
          role="status"
          className="rounded-2xl border border-[#cfe0d4] bg-surface-sage p-4 text-xs leading-relaxed text-pine"
        >
          <p className="flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            Demo Login Validated (UI Preview Only)
          </p>
          <p className="mt-1 text-ink-secondary">
            Form validation succeeded for{" "}
            <span className="font-semibold text-ink">{submittedDemoEmail}</span>
            . No session token was issued—real authentication connects to
            Supabase Auth and NestJS in a later phase.
          </p>
          <Link
            href="/account"
            className="mt-3 inline-flex h-9 items-center justify-center rounded-full bg-pine px-4 text-xs font-semibold text-white hover:bg-pine-hover"
          >
            Preview Customer Account
          </Link>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label
            htmlFor="login-email"
            className="mb-1.5 block text-xs font-semibold text-ink"
          >
            Email Address
            <span className="ml-0.5 text-[#9a3b29]" aria-hidden="true">
              *
            </span>
          </label>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            value={values.email}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, email: event.target.value }));
              if (errors.email) {
                setErrors((prev) => ({ ...prev, email: undefined }));
              }
            }}
            aria-required="true"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "login-email-error" : undefined}
            placeholder="you@example.com"
            className={cn(
              errors.email && "border-[#b54d38] focus-visible:ring-[#b54d38]"
            )}
          />
          {errors.email ? (
            <p
              id="login-email-error"
              role="alert"
              className="mt-1.5 text-xs font-medium text-[#9a3b29]"
            >
              {errors.email}
            </p>
          ) : null}
        </div>

        <PasswordInput
          id="login-password"
          label="Password"
          value={values.password}
          error={errors.password}
          autoComplete="current-password"
          onChange={(password) => {
            setValues((prev) => ({ ...prev, password }));
            if (errors.password) {
              setErrors((prev) => ({ ...prev, password: undefined }));
            }
          }}
        />

        <div className="flex items-center justify-between gap-3 text-xs">
          <label className="flex cursor-pointer items-center gap-2 text-ink-secondary">
            <input
              type="checkbox"
              checked={values.rememberMe}
              onChange={(event) =>
                setValues((prev) => ({
                  ...prev,
                  rememberMe: event.target.checked,
                }))
              }
              className="h-4 w-4 rounded accent-pine"
            />
            <span>Remember me (visual only)</span>
          </label>

          <Link
            href="/forgot-password"
            className="font-semibold text-pine hover:underline"
          >
            Forgot password?
          </Link>
        </div>

        <Button type="submit" size="lg" className="w-full">
          Log In (Demo)
        </Button>
      </form>
    </div>
  );
}
