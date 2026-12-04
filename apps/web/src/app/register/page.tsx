import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthFormShell } from "@/components/auth/auth-form-shell";
import { RegisterForm } from "@/components/auth/register-form";

export const metadata: Metadata = {
  title: "Create Account",
  description:
    "Create your StoreSide account to shop independent storefronts or launch your own maker store.",
};

function RegisterFormFallback() {
  return (
    <div className="space-y-4">
      <div className="h-11 animate-pulse rounded-xl bg-surface-muted" />
      <div className="h-11 animate-pulse rounded-xl bg-surface-muted" />
      <div className="h-11 animate-pulse rounded-xl bg-surface-muted" />
      <div className="h-12 animate-pulse rounded-full bg-surface-muted" />
    </div>
  );
}

export default function RegisterPage() {
  return (
    <AuthFormShell
      badgeText="Join StoreSide"
      title="Create your account"
      subtitle="Sign up with your email to save your profile, manage store invitations, and open a storefront."
      footerPrompt="Already have an account?"
      footerLinkLabel="Sign in"
      footerLinkHref="/login"
    >
      <Suspense fallback={<RegisterFormFallback />}>
        <RegisterForm />
      </Suspense>
    </AuthFormShell>
  );
}
