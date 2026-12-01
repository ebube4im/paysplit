import type { Metadata } from "next";
import { LayoutDashboard } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { redirect } from "next/navigation";
import { SetupChecklist } from "@/components/onboarding/setup-checklist";
import { EmptyState } from "@/components/states/empty-state";
import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { getOnboarding } from "@/server/services/users";

export const metadata: Metadata = { title: "Dashboard" };

function greeting(hour: number) {
  if (hour < 12) return "Good Morning";
  if (hour < 17) return "Good Afternoon";
  return "Good Evening";
}

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const onboarding = await getOnboarding(getDb(), user);
  const now = new Date();
  const hour = Number(formatInTimeZone(now, user.timezone, "H"));

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-primary-900 px-6 py-7 text-white sm:px-8">
        <h1 className="text-2xl font-semibold tracking-tight">
          {greeting(hour)}, {user.firstName || "there"}
        </h1>
        <p className="mt-1 text-sm text-primary-100">
          {formatInTimeZone(now, user.timezone, "EEEE, d MMMM yyyy")}
        </p>
      </section>

      {!onboarding.done && <SetupChecklist {...onboarding} />}

      <EmptyState
        icon={LayoutDashboard}
        title="No salary yet"
        description="Once your salary lands in your PaySplit account, your balances and splits appear here."
      />
    </div>
  );
}
