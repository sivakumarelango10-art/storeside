import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignupFormClient } from "@/components/auth/signup-form-client";

export const metadata: Metadata = {
  title: "Sign Up",
  description:
    "Create account preview screen for StoreSide shoppers.",
};

/** Customer signup demonstration route (/signup). */
export default function SignupPage() {
  return (
    <AuthShell
      title="Create your account"
      subtitle="Join StoreSide to save favorites, manage addresses, and track plastic-free orders."
      footerText="Already have an account?"
      footerLinkLabel="Log in"
      footerLinkHref="/login"
    >
      <SignupFormClient />
    </AuthShell>
  );
}
