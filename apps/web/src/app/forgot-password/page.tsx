import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordClient } from "@/components/auth/forgot-password-client";

export const metadata: Metadata = {
  title: "Forgot Password",
  description:
    "Password reset preview screen for StoreSide customer accounts.",
};

/** Customer forgot-password demonstration route (/forgot-password). */
export default function ForgotPasswordPage() {
  return (
    <AuthShell
      title="Reset password"
      subtitle="Enter your email address to preview the password reset flow."
      footerText="Remembered your password?"
      footerLinkLabel="Back to login"
      footerLinkHref="/login"
    >
      <ForgotPasswordClient />
    </AuthShell>
  );
}
