import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginFormClient } from "@/components/auth/login-form-client";

export const metadata: Metadata = {
  title: "Login",
  description:
    "Sign in preview screen for StoreSide customer accounts.",
};

/** Customer login demonstration route (/login). */
export default function LoginPage() {
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Preview the StoreSide customer sign-in experience."
      footerText="New to StoreSide?"
      footerLinkLabel="Create an account"
      footerLinkHref="/signup"
    >
      <LoginFormClient />
    </AuthShell>
  );
}
