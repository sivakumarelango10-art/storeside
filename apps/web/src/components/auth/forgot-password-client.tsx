"use client";

import * as React from "react";
import { CheckCircle2 } from "lucide-react";
import { validateForgotPasswordForm } from "@/lib/account";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Frontend-only password reset preview form. */
export function ForgotPasswordClient() {
  const [email, setEmail] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = React.useState<string | null>(
    null
  );

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateForgotPasswordForm({ email });
    if (validation.email) {
      setError(validation.email);
      setSubmittedEmail(null);
      return;
    }
    setError(null);
    setSubmittedEmail(email.trim());
  };

  return (
    <div className="space-y-5">
      {submittedEmail ? (
        <div
          role="status"
          className="rounded-2xl border border-[#cfe0d4] bg-surface-sage p-4 text-xs leading-relaxed text-pine"
        >
          <p className="flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            Demo Reset Preview Triggered
          </p>
          <p className="mt-1 text-ink-secondary">
            In production, a password reset link would be sent to{" "}
            <span className="font-semibold text-ink">{submittedEmail}</span>. No
            email was sent in this frontend demonstration.
          </p>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label
            htmlFor="forgot-email"
            className="mb-1.5 block text-xs font-semibold text-ink"
          >
            Account Email Address
            <span className="ml-0.5 text-[#9a3b29]" aria-hidden="true">
              *
            </span>
          </label>
          <Input
            id="forgot-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (error) setError(null);
            }}
            aria-required="true"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "forgot-email-error" : undefined}
            placeholder="you@example.com"
            className={cn(
              error && "border-[#b54d38] focus-visible:ring-[#b54d38]"
            )}
          />
          {error ? (
            <p
              id="forgot-email-error"
              role="alert"
              className="mt-1.5 text-xs font-medium text-[#9a3b29]"
            >
              {error}
            </p>
          ) : null}
        </div>

        <Button type="submit" size="lg" className="w-full">
          Send Reset Preview
        </Button>
      </form>
    </div>
  );
}
