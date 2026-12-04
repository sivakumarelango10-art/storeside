"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { validateSignupForm } from "@/lib/account";
import type { SignupFormValues } from "@/types/account";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/auth/password-input";

/** Frontend-only customer registration demonstration form (no password storage). */
export function SignupFormClient() {
  const [values, setValues] = React.useState<SignupFormValues>({
    fullName: "",
    email: "",
    mobileNumber: "",
    password: "",
    confirmPassword: "",
    acceptedTerms: false,
  });
  const [errors, setErrors] = React.useState<
    Partial<Record<keyof SignupFormValues, string>>
  >({});
  const [submittedDemoName, setSubmittedDemoName] = React.useState<
    string | null
  >(null);

  const updateField = <K extends keyof SignupFormValues>(
    field: K,
    val: SignupFormValues[K]
  ) => {
    setValues((prev) => ({ ...prev, [field]: val }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateSignupForm(values);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      setSubmittedDemoName(null);
      return;
    }
    setErrors({});
    setSubmittedDemoName(values.fullName.trim());
    setValues((prev) => ({
      ...prev,
      password: "",
      confirmPassword: "",
    }));
  };

  return (
    <div className="space-y-5">
      {submittedDemoName ? (
        <div
          role="status"
          className="rounded-2xl border border-[#cfe0d4] bg-surface-sage p-4 text-xs leading-relaxed text-pine"
        >
          <p className="flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            Demo Signup Validated (UI Preview Only)
          </p>
          <p className="mt-1 text-ink-secondary">
            Form validation passed for{" "}
            <span className="font-semibold text-ink">{submittedDemoName}</span>.
            No real account was created and passwords were not stored.
          </p>
          <Link
            href="/account"
            className="mt-3 inline-flex h-9 items-center justify-center rounded-full bg-pine px-4 text-xs font-semibold text-white hover:bg-pine-hover"
          >
            Explore Demo Account
          </Link>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label
            htmlFor="signup-name"
            className="mb-1.5 block text-xs font-semibold text-ink"
          >
            Full Name
            <span className="ml-0.5 text-[#9a3b29]" aria-hidden="true">
              *
            </span>
          </label>
          <Input
            id="signup-name"
            type="text"
            autoComplete="name"
            value={values.fullName}
            onChange={(e) => updateField("fullName", e.target.value)}
            aria-required="true"
            aria-invalid={Boolean(errors.fullName)}
            aria-describedby={errors.fullName ? "signup-name-error" : undefined}
            placeholder="Ananya Sharma"
            className={cn(
              errors.fullName && "border-[#b54d38] focus-visible:ring-[#b54d38]"
            )}
          />
          {errors.fullName ? (
            <p
              id="signup-name-error"
              role="alert"
              className="mt-1.5 text-xs font-medium text-[#9a3b29]"
            >
              {errors.fullName}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="signup-email"
            className="mb-1.5 block text-xs font-semibold text-ink"
          >
            Email Address
            <span className="ml-0.5 text-[#9a3b29]" aria-hidden="true">
              *
            </span>
          </label>
          <Input
            id="signup-email"
            type="email"
            autoComplete="email"
            value={values.email}
            onChange={(e) => updateField("email", e.target.value)}
            aria-required="true"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "signup-email-error" : undefined}
            placeholder="you@example.com"
            className={cn(
              errors.email && "border-[#b54d38] focus-visible:ring-[#b54d38]"
            )}
          />
          {errors.email ? (
            <p
              id="signup-email-error"
              role="alert"
              className="mt-1.5 text-xs font-medium text-[#9a3b29]"
            >
              {errors.email}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="signup-mobile"
            className="mb-1.5 block text-xs font-semibold text-ink"
          >
            Mobile Number
            <span className="ml-0.5 text-[#9a3b29]" aria-hidden="true">
              *
            </span>
          </label>
          <Input
            id="signup-mobile"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={values.mobileNumber}
            onChange={(e) => updateField("mobileNumber", e.target.value)}
            aria-required="true"
            aria-invalid={Boolean(errors.mobileNumber)}
            aria-describedby={
              errors.mobileNumber ? "signup-mobile-error" : undefined
            }
            placeholder="9876543210"
            className={cn(
              errors.mobileNumber &&
                "border-[#b54d38] focus-visible:ring-[#b54d38]"
            )}
          />
          {errors.mobileNumber ? (
            <p
              id="signup-mobile-error"
              role="alert"
              className="mt-1.5 text-xs font-medium text-[#9a3b29]"
            >
              {errors.mobileNumber}
            </p>
          ) : null}
        </div>

        <PasswordInput
          id="signup-password"
          label="Password"
          value={values.password}
          error={errors.password}
          autoComplete="new-password"
          onChange={(password) => updateField("password", password)}
        />

        <PasswordInput
          id="signup-confirm-password"
          label="Confirm Password"
          value={values.confirmPassword}
          error={errors.confirmPassword}
          placeholder="Re-enter your password"
          autoComplete="new-password"
          onChange={(confirmPassword) =>
            updateField("confirmPassword", confirmPassword)
          }
        />

        <div>
          <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-ink-secondary">
            <input
              type="checkbox"
              checked={values.acceptedTerms}
              onChange={(e) => updateField("acceptedTerms", e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-pine"
            />
            <span>
              I agree to StoreSide&apos;s demonstration terms and privacy
              guidelines.
            </span>
          </label>
          {errors.acceptedTerms ? (
            <p role="alert" className="mt-1.5 text-xs font-medium text-[#9a3b29]">
              {errors.acceptedTerms}
            </p>
          ) : null}
        </div>

        <Button type="submit" size="lg" className="w-full">
          Create Demo Account
        </Button>
      </form>
    </div>
  );
}
