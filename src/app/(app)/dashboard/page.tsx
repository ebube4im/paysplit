import type { Metadata } from "next";
import { formatInTimeZone } from "date-fns-tz";
import { ChevronRight, LayoutDashboard, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SalaryCard } from "@/components/dashboard/salary-card";
import { CreateWalletDialog } from "@/components/destinations/create-dialogs";
import { SetupChecklist } from "@/components/onboarding/setup-checklist";
import { RunNowButton } from "@/components/rules/run-now";
import { EmptyState } from "@/components/states/empty-state";
import { Card, StatusChip } from "@/components/ui-kit";
import { triggerLabel } from "@/lib/labels";
import { getCurrentUser } from "@/server/auth/session";
import { formatNaira } from "@/server/core/money";
import { nextExpectedSalaryDate } from "@/server/core/scheduler";
import { getDb } from "@/server/db";
import { listWallets } from "@/server/services/destinations";
import { listExecutions } from "@/server/services/executions";
import { listRules } from "@/server/services/rules";
import { getSalaryAccount } from "@/server/services/salary-account";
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
  const db = getDb();
  const [onboarding, account, wallets, executions, { rules }] = await Promise.all([
    getOnboarding(db, user),
    getSalaryAccount(db, user),
    listWallets(db, user.id),
    listExecutions(db, user.id),
    listRules(db, user),
  ]);
  const now = new Date();
  const hour = Number(formatInTimeZone(now, user.timezone, "H"));
  const totalWallets = wallets.reduce((s, w) => s + w.balanceKobo, 0n);
  const last = executions[0];
  const lastAllocated = last ? last.totalToWalletsKobo + last.totalToBeneficiariesKobo : 0n;
  const pctOfSalary =
    last && last.baseAmountKobo > 0n ? Number((lastAllocated * 100n) / last.baseAmountKobo) : null;
  const next = user.expectedSalaryDay
    ? nextExpectedSalaryDate(now, user.expectedSalaryDay, user.timezone)
    : null;
  const activeRules = rules.filter((r) => r.status === "active").length;
  const verified = user.kycStatus === "approved";

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-6 rounded-2xl bg-gradient-to-br from-gray-950 via-primary-950 to-primary-900 px-6 py-8 text-white sm:flex-row sm:items-end sm:justify-between sm:px-8">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">
            {greeting(hour)}, {user.firstName || "there"}!
          </h1>
          <p className="mt-1 text-sm text-primary-100">
            {formatInTimeZone(now, user.timezone, "EEEE, MMMM do, yyyy")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {verified && account.balanceKobo > 0n && <RunNowButton />}
          <CreateWalletDialog />
        </div>
      </section>

      {!verified && (
        <p className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning-strong">
          <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
          You can set up wallets and rules now. Money moves once you{" "}
          <Link href="/onboarding/kyc" className="font-semibold underline">
            verify your identity
          </Link>
          .
        </p>
      )}

      {!onboarding.done && <SetupChecklist {...onboarding} />}

      <div className="grid gap-4 lg:grid-cols-4">
        <Card className="lg:col-span-1">
          <SalaryCard
            balance={formatNaira(account.balanceKobo)}
            accountNumber={account.accountNumber}
            accountName={account.accountName}
            bankName={account.bankName}
            status={account.status}
            eligible={account.eligible}
          />
        </Card>
        {[
          {
            title: "Split Allocation",
            value: formatNaira(lastAllocated),
            sub: `${activeRules} active rule${activeRules === 1 ? "" : "s"}`,
            extra: pctOfSalary !== null ? `${pctOfSalary}% of salary` : null,
            href: "/split-rules",
          },
          {
            title: "Total in Wallets",
            value: formatNaira(totalWallets),
            sub: `${wallets.length} active wallet${wallets.length === 1 ? "" : "s"}`,
            extra: null,
            href: "/destinations",
          },
          {
            title: "Expected Next Split Run",
            value: next
              ? next.toLocaleDateString("en-NG", { dateStyle: "medium", timeZone: user.timezone })
              : "Not set",
            sub: next ? "Runs when salary arrives" : "Set your salary day in Settings",
            extra: null,
            href: next ? "/split-rules" : "/settings",
          },
        ].map((k) => (
          <Link
            key={k.title}
            href={k.href}
            className="group rounded-2xl border bg-gradient-to-b from-primary-50 to-white p-5 transition-shadow hover:shadow-sm"
          >
            <p className="flex items-center justify-between text-sm font-medium">
              {k.title}{" "}
              <ChevronRight
                className="size-4 text-gray-600 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </p>
            <p className="mt-4 text-2xl font-semibold tabular-nums">{k.value}</p>
            <p className="mt-1 flex justify-between text-xs text-gray-700">
              <span>{k.sub}</span>
              {k.extra && <span className="font-medium text-success-strong">{k.extra}</span>}
            </p>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="mb-4 font-semibold">Recent Activity &amp; Splits</h2>
          {executions.length === 0 ? (
            <EmptyState
              icon={LayoutDashboard}
              title="No splits yet"
              description="When your salary arrives it is split by your active rules, and the results appear here."
              className="border-0 py-8"
            />
          ) : (
            <ul className="divide-y">
              {executions.slice(0, 6).map((e) => (
                <li key={e.id}>
                  <Link
                    href={`/split-rules/history/${e.id}`}
                    className="flex flex-wrap items-center gap-3 py-3 text-sm hover:text-primary-700"
                  >
                    <span className="min-w-32">
                      {e.startedAt.toLocaleDateString("en-NG", {
                        dateStyle: "medium",
                        timeZone: user.timezone,
                      })}
                    </span>
                    <span className="flex-1">
                      {triggerLabel(e.trigger)} of {formatNaira(e.baseAmountKobo)}
                    </span>
                    <span className="tabular-nums">
                      {formatNaira(e.totalToWalletsKobo + e.totalToBeneficiariesKobo)} allocated
                    </span>
                    <StatusChip status={e.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h2 className="mb-4 flex items-center justify-between font-semibold">
            Wallets{" "}
            <Link href="/destinations" className="text-sm font-medium text-primary-700">
              See all
            </Link>
          </h2>
          {wallets.length === 0 ? (
            <p className="text-sm text-muted-foreground">No wallets yet.</p>
          ) : (
            <ul className="space-y-2">
              {wallets.slice(0, 5).map((w) => (
                <li
                  key={w.id}
                  className="flex items-center justify-between rounded-xl bg-gray-50 px-4 py-3"
                >
                  <span>
                    <span className="block text-sm font-medium">{w.name}</span>
                    <span className="text-xs text-gray-700">{w.category}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{formatNaira(w.balanceKobo)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
