import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { ProfileForm } from "@/components/onboarding/profile-form";
import { getCurrentUser } from "@/server/auth/session";
import { SUPPORTED_COUNTRIES, countryName } from "@/shared/schemas/profile";

export const metadata: Metadata = { title: "Your details" };

export default async function OnboardingProfilePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in?next=/onboarding");
  return (
    <AuthShell
      title={`Welcome, ${user.firstName || "there"}`}
      description="Tell us where you live so we can verify you and open your salary account."
    >
      <ProfileForm
        countries={[...SUPPORTED_COUNTRIES]
          .map((code) => ({ code, name: countryName(code) }))
          .sort((a, b) =>
            a.code === "NG" ? -1 : b.code === "NG" ? 1 : a.name.localeCompare(b.name),
          )}
        defaultCountry={user.country}
        defaultPhone={user.phoneE164}
      />
    </AuthShell>
  );
}
