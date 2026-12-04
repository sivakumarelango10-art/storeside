import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthFormShell } from "@/components/auth/auth-form-shell";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export const metadata: Metadata = {
  title: "Reset Password",
  description: "Set a new password for your StoreSide account.",
};

function ResetPasswordFallback() {
  return (
    <div className="space-y-4">
      <div className="h-11 animate-pulse rounded-xl bg-surface-muted" />
      <div className="h-11 animate-pulse rounded-xl bg-surface-muted" />
      <div className="h-12 animate-pulse rounded-full bg-surface-muted" />
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthFormShell
      badgeText="Password Recovery"
      title="Set a new password"
      subtitle="Enter a strong password with at least 8 characters to regain access to your account."
      footerPrompt="Remembered your password?"
      footerLinkLabel="Sign in"
      footerLinkHref="/login"
    >
      <Suspense fallback={<ResetPasswordFallback />}>
        <ResetPasswordForm />
      </Suspense>
    </AuthFormShell>
  );
}
