import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthFormShell } from "@/components/auth/auth-form-shell";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Sign In",
  description:
    "Sign in to your StoreSide account to manage your profile, storefronts, and saved preferences.",
};

function LoginFormFallback() {
  return (
    <div className="space-y-4">
      <div className="h-11 animate-pulse rounded-xl bg-surface-muted" />
      <div className="h-11 animate-pulse rounded-xl bg-surface-muted" />
      <div className="h-12 animate-pulse rounded-full bg-surface-muted" />
    </div>
  );
}

export default function LoginPage() {
  return (
    <AuthFormShell
      badgeText="StoreSide Account"
      title="Welcome back"
      subtitle="Sign in with your email and password to access your verified StoreSide account."
      footerPrompt="New to StoreSide?"
      footerLinkLabel="Create an account"
      footerLinkHref="/register"
    >
      <Suspense fallback={<LoginFormFallback />}>
        <LoginForm />
      </Suspense>
    </AuthFormShell>
  );
}
