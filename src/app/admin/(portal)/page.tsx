import type { Metadata } from "next";
import { AdminPayinForm } from "@/components/admin/payin-form";
import { ApiButton } from "@/components/ui-kit";
import { reconciliationOverview } from "@/server/services/reconciliation";
import { Card, StatusChip } from "@/components/ui-kit";
import { formatNaira } from "@/server/core/money";
import { getDb } from "@/server/db";
import {
  adminListPayins,
  adminListUsers,
  adminOverview,
  adminSalaryTransactions,
} from "@/server/services/admin";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminHome({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const db = getDb();
  const [o, users, payins, salaries, recon] = await Promise.all([
    adminOverview(db),
    adminListUsers(db, q?.slice(0, 100)),
    adminListPayins(db),
    adminSalaryTransactions(db),
    reconciliationOverview(db),
  ]);

  return (
    <div className="space-y-8">
      <section aria-labelledby="ov" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <h1 id="ov" className="sr-only">
          Overview
        </h1>
        {[
          ["Total users", String(o.totalUsers)],
          ["Verified", String(o.verifiedUsers)],
          ["Unverified", String(o.unverifiedUsers)],
          ["Confirmed salary", formatNaira(o.totalConfirmedSalaryKobo)],
          ["Test pay-ins", String(o.testPayins)],
        ].map(([k, v]) => (
          <Card key={k} className="p-4 sm:p-4">
            <p className="text-xs text-gray-700">{k}</p>
            <p className="text-xl font-semibold tabular-nums">{v}</p>
          </Card>
        ))}
      </section>

      <section aria-labelledby="users">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h2 id="users" className="text-lg font-semibold">
            Users &amp; test salary pay-in
          </h2>
          <form className="flex gap-2" role="search">
            <label htmlFor="q" className="sr-only">
              Search users
            </label>
            <input
              id="q"
              name="q"
              defaultValue={q}
              placeholder="Search name or email"
              className="h-10 rounded-md border px-3 text-sm"
            />
            <button className="h-10 rounded-md bg-primary-700 px-4 text-sm font-medium text-white">
              Search
            </button>
          </form>
        </div>
        <Card className="p-0 sm:p-0">
          <ul className="divide-y">
            {users.length === 0 && (
              <li className="p-5 text-sm text-muted-foreground">No users found.</li>
            )}
            {users.map((u) => (
              <li key={u.id} className="grid gap-3 p-5 lg:grid-cols-2">
                <div className="space-y-1 text-sm">
                  <p className="font-medium">
                    {u.name || "—"} <span className="font-normal text-gray-700">{u.email}</span>
                  </p>
                  <p className="flex flex-wrap items-center gap-2">
                    KYC <StatusChip status={u.kycStatus} />
                    {u.salaryAccount && (
                      <span className="text-gray-700">
                        · {u.salaryAccount.bankName} {u.salaryAccount.accountNumber}
                      </span>
                    )}
                  </p>
                  {u.eligibilityNote && (
                    <p className="text-xs text-gray-700">
                      {u.eligibleForPayin ? "Note: " : "Not eligible: "}
                      {u.eligibilityNote}
                    </p>
                  )}
                </div>
                {u.eligibleForPayin ? (
                  <AdminPayinForm userId={u.id} userLabel={u.name || u.email} />
                ) : (
                  <p className="text-sm text-gray-700">Pay-in unavailable until eligible.</p>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </section>

      <section aria-labelledby="runs">
        <h2 id="runs" className="mb-3 text-lg font-semibold">
          Pay-in runs
        </h2>
        <Card className="overflow-x-auto p-0 sm:p-0">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-700">
              <tr>
                {["Date", "User", "Amount", "Reference", "Run", "Split"].map((h) => (
                  <th key={h} className="px-4 py-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {payins.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                    No admin test runs yet.
                  </td>
                </tr>
              )}
              {payins.map(({ run, email, executionStatus }) => (
                <tr key={run.id}>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {run.createdAt.toLocaleString("en-NG", {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: "Africa/Lagos",
                    })}
                  </td>
                  <td className="px-4 py-3">{email}</td>
                  <td className="px-4 py-3 tabular-nums">{formatNaira(run.amountKobo)}</td>
                  <td className="px-4 py-3 font-mono text-xs">{run.providerReference}</td>
                  <td className="px-4 py-3">
                    <StatusChip status={run.status} />
                  </td>
                  <td className="px-4 py-3">
                    {executionStatus ? <StatusChip status={executionStatus} /> : (run.error ?? "—")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <section aria-labelledby="salaries">
        <h2 id="salaries" className="mb-3 text-lg font-semibold">
          Salary transactions
        </h2>
        <Card className="overflow-x-auto p-0 sm:p-0">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-700">
              <tr>
                {["Received", "User", "Amount", "Reference", "Cycle", "Test"].map((h) => (
                  <th key={h} className="px-4 py-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {salaries.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                    No salary payments yet.
                  </td>
                </tr>
              )}
              {salaries.map(({ p, email }) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {p.receivedAt.toLocaleString("en-NG", {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: "Africa/Lagos",
                    })}
                  </td>
                  <td className="px-4 py-3">{email}</td>
                  <td className="px-4 py-3 tabular-nums">{formatNaira(p.amountKobo)}</td>
                  <td className="px-4 py-3 font-mono text-xs">{p.providerReference}</td>
                  <td className="px-4 py-3">{p.cycleKey}</td>
                  <td className="px-4 py-3">{p.isTest ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <section aria-labelledby="recon">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="recon" className="text-lg font-semibold">
            Reconciliation
          </h2>
          <ApiButton path="/api/v1/admin/reconciliation/run" success="Reconciliation finished">
            Run reconciliation (last 7 days)
          </ApiButton>
        </div>
        <p className="mb-3 text-sm text-gray-700">
          Last run:{" "}
          {recon.runs[0]
            ? `${recon.runs[0].startedAt.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" })} · ${recon.runs[0].checkedCount} records checked · ${recon.runs[0].issueCount} issues · ${recon.runs[0].status}`
            : "never"}
        </p>
        <Card className="overflow-x-auto p-0 sm:p-0">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-700">
              <tr>
                {["Type", "Entity", "Reference", "Ours", "Provider", "Found"].map((h) => (
                  <th key={h} className="px-4 py-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {recon.issues.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                    No open reconciliation issues.
                  </td>
                </tr>
              )}
              {recon.issues.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-3">
                    <StatusChip status={i.type} />
                  </td>
                  <td className="px-4 py-3">{i.entity}</td>
                  <td className="px-4 py-3 font-mono text-xs">{i.reference}</td>
                  <td className="px-4 py-3 font-mono text-xs">{JSON.stringify(i.localValue)}</td>
                  <td className="px-4 py-3 font-mono text-xs">{JSON.stringify(i.providerValue)}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {i.createdAt.toLocaleDateString("en-NG")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>
    </div>
  );
}
