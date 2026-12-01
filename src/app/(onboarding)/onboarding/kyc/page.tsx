import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { KycFlow } from "@/components/onboarding/kyc-flow";
import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { KYC_FIELDS_BY_COUNTRY } from "@/server/ports/VerificationProvider";
import { getKycStatus } from "@/server/services/kyc";

export const metadata: Metadata = { title: "Verify your identity" };

export default async function KycPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in?next=/onboarding/kyc");
  if (!user.country || !user.phoneE164) redirect("/onboarding");
  const live = KYC_FIELDS_BY_COUNTRY[user.country]?.live;
  const kyc = await getKycStatus(getDb(), user);
  return (
    <AuthShell
      title="Verify your identity"
      description="Required before money can move. Takes about a minute."
      footer={
        <Link
          href="/dashboard"
          className="font-medium text-primary-700 underline-offset-4 hover:underline"
        >
          Do this later
        </Link>
      }
    >
      {live ? (
        <KycFlow
          initial={kyc}
          sandbox={(process.env.DOJAH_BASE_URL ?? "sandbox").includes("sandbox")}
        />
      ) : (
        <p className="rounded-xl bg-warning/10 p-4 text-sm text-warning-strong">
          Identity verification isn&apos;t live for your country yet. You can still create wallets,
          beneficiaries and rules; money movement unlocks once verification launches in your region.
        </p>
      )}
    </AuthShell>
  );
}
