import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { VerifyEmailPanel } from "@/components/auth/verify-email-panel";

export const metadata: Metadata = { title: "Verify your email" };

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; sent?: string; error?: string }>;
}) {
  const { email, sent, error } = await searchParams;
  return (
    <AuthShell
      title="Check your inbox"
      description="Verify your email address to continue."
      footer={
        <Link
          href="/sign-in"
          className="font-medium text-primary-700 underline-offset-4 hover:underline"
        >
          Back to sign in
        </Link>
      }
    >
      <VerifyEmailPanel email={email} justSent={sent === "1"} expired={error === "link_expired"} />
    </AuthShell>
  );
}
