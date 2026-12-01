import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { SalaryDayForm } from "@/components/settings/salary-day-form";
import { Card, StatusChip } from "@/components/ui-kit";
import { getCurrentUser } from "@/server/auth/session";
import { formatNaira } from "@/server/core/money";
import { getDb } from "@/server/db";
import { getSalaryAccount } from "@/server/services/salary-account";
import { countryName } from "@/shared/schemas/profile";

export const metadata: Metadata = { title: "Profile & Settings" };

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const account = await getSalaryAccount(getDb(), user);
  return (
    <>
      <PageHeader
        title="Profile & Settings"
        description="Your profile, verification, salary account and preferences."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-semibold">Profile</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-gray-700">Name</dt>
              <dd>
                {user.firstName} {user.lastName}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-700">Email</dt>
              <dd>{user.email}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-700">Country</dt>
              <dd>{user.country ? countryName(user.country) : "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-700">Phone</dt>
              <dd>{user.phoneE164 ?? "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-700">Verification</dt>
              <dd>
                <StatusChip status={user.kycStatus} />
              </dd>
            </div>
          </dl>
        </Card>
        <Card id="salary-account">
          <h2 className="mb-3 font-semibold">Salary account</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-gray-700">Status</dt>
              <dd>
                <StatusChip status={account.status} />
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-700">Account number</dt>
              <dd className="font-mono">{account.accountNumber ?? "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-700">Bank</dt>
              <dd>{account.bankName ?? "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-700">Account name</dt>
              <dd>{account.accountName ?? "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-700">Balance</dt>
              <dd className="tabular-nums">{formatNaira(account.balanceKobo)}</dd>
            </div>
          </dl>
        </Card>
        <Card id="salary-day">
          <h2 className="mb-1 font-semibold">Expected salary day</h2>
          <p className="mb-3 text-sm text-gray-700">
            Used for reminders and your next expected split date. It never triggers a split on its
            own — only an actual salary does.
          </p>
          <SalaryDayForm current={user.expectedSalaryDay} />
        </Card>
      </div>
    </>
  );
}
