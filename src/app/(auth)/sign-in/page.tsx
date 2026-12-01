import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignInForm } from "@/components/auth/sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string }>;
}) {
  const { next, reset } = await searchParams;
  return (
    <AuthShell
      title="Welcome back"
      description={
        reset
          ? "Your password was updated. Sign in with your new password."
          : "Sign in to manage your salary splits."
      }
      footer={
        <>
          New to PaySplit?{" "}
          <Link
            href="/sign-up"
            className="font-medium text-primary-700 underline-offset-4 hover:underline"
          >
            Create an account
          </Link>
        </>
      }
    >
      <SignInForm next={next} />
    </AuthShell>
  );
}
