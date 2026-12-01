import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignInForm } from "@/components/auth/sign-in-form";

export const metadata: Metadata = { title: "Admin sign in" };

export default function AdminSignInPage() {
  return (
    <AuthShell
      title="Admin portal"
      description="Sign in with an administrator account."
      footer={
        <Link
          href="/forgot-password"
          className="font-medium text-primary-700 underline-offset-4 hover:underline"
        >
          Forgot password?
        </Link>
      }
    >
      <SignInForm next="/admin" />
    </AuthShell>
  );
}
