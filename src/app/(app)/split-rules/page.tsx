import type { Metadata } from "next";
import { SplitSquareHorizontal } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { RuleBuilder } from "@/components/rules/rule-builder";
import { RunNowButton } from "@/components/rules/run-now";
import { EmptyState } from "@/components/states/empty-state";
import { ApiButton, Card, StatusChip } from "@/components/ui-kit";
import { triggerLabel } from "@/lib/labels";
import { getCurrentUser } from "@/server/auth/session";
import { formatNaira } from "@/server/core/money";
import { getDb } from "@/server/db";
import { listBeneficiaries, listWallets } from "@/server/services/destinations";
import { listExecutions } from "@/server/services/executions";
import { listRules } from "@/server/services/rules";

export const metadata: Metadata = { title: "Split Rules" };

export default async function SplitRulesPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string; filter?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const { new: preselect, filter = "all" } = await searchParams;
  const db = getDb();
  const [{ rules, warnings, nextExpectedDate }, wallets, beneficiaries, executions] =
    await Promise.all([
      listRules(db, user),
      listWallets(db, user.id),
      listBeneficiaries(db, user.id),
      listExecutions(db, user.id),
    ]);
  const destinations = [
    ...wallets.map((w) => ({ type: "wallet" as const, id: w.id, name: w.name, hasRule: !!w.rule })),
    ...beneficiaries.map((b) => ({
      type: "beneficiary" as const,
      id: b.id,
      name: b.name,
      hasRule: !!b.rule,
    })),
  ];
  const shown = filter === "all" ? rules : rules.filter((r) => r.status === filter);
  const verified = user.kycStatus === "approved";

  return (
    <>
      <PageHeader
        title="Split Rules"
        description={
          nextExpectedDate
            ? `Expected next salary: ${nextExpectedDate.toLocaleDateString("en-NG", { dateStyle: "medium", timeZone: user.timezone })}. Splits run when salary actually arrives.`
            : "Splits run automatically when your salary arrives."
        }
        actions={
          <>
            <RuleBuilder
              destinations={destinations}
              preselect={preselect}
              defaultOpen={!!preselect}
            />
            <RunNowButton
              disabled={!verified}
              disabledReason="Verify your identity to run splits"
            />
          </>
        }
      />
      {warnings.map((w) => (
        <p
          key={w}
          role="alert"
          className="mb-4 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning-strong"
        >
          {w}
        </p>
      ))}

      <nav aria-label="Filter rules" className="mb-4 flex flex-wrap gap-2">
        {["all", "active", "paused", "draft"].map((f) => (
          <Link
            key={f}
            href={`/split-rules?filter=${f}`}
            aria-current={filter === f ? "page" : undefined}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${filter === f ? "bg-primary-700 text-white" : "bg-white text-gray-700 ring-1 ring-border"}`}
          >
            {f[0].toUpperCase() + f.slice(1)}
          </Link>
        ))}
      </nav>

      {destinations.length === 0 ? (
        <EmptyState
          icon={SplitSquareHorizontal}
          title="Create a destination first"
          description="Rules send money to a wallet or a beneficiary."
          action={
            <Link className="font-medium text-primary-700 underline" href="/destinations">
              Go to Destination
            </Link>
          }
        />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={SplitSquareHorizontal}
          title="No split rules yet"
          description="Add a rule to send a fixed amount or a percentage of each salary to a destination."
        />
      ) : (
        <Card className="p-0 sm:p-0">
          <ul className="divide-y">
            {shown.map((r) => (
              <li key={r.id} id={r.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <span
                  className="flex size-8 items-center justify-center rounded-full bg-primary-50 text-sm font-semibold text-primary-800"
                  aria-label={`Priority ${r.priority}`}
                >
                  {r.priority}
                </span>
                <div className="min-w-40 flex-1">
                  <p className="font-medium">{r.name}</p>
                  <p className="text-sm text-gray-700">
                    {r.valueLabel} → {r.destinationName}{" "}
                    <span className="text-xs">({r.destinationType})</span>
                  </p>
                </div>
                <StatusChip status={r.status} />
                <div className="flex gap-1">
                  {r.status !== "active" ? (
                    <ApiButton
                      path={`/api/v1/split-rules/${r.id}/activate`}
                      size="sm"
                      variant="outline"
                      success="Rule activated"
                    >
                      Activate
                    </ApiButton>
                  ) : (
                    <ApiButton
                      path={`/api/v1/split-rules/${r.id}/pause`}
                      size="sm"
                      variant="outline"
                      success="Rule paused"
                    >
                      Pause
                    </ApiButton>
                  )}
                  <ApiButton
                    path={`/api/v1/split-rules/${r.id}`}
                    method="DELETE"
                    size="sm"
                    variant="ghost"
                    confirm={`Delete rule "${r.name}"? Past history is kept.`}
                    success="Rule deleted"
                  >
                    Delete
                  </ApiButton>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <h2 className="mt-10 mb-3 text-lg font-semibold">Split history</h2>
      {executions.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No splits yet. Your first split runs when salary arrives.
        </p>
      ) : (
        <Card className="overflow-x-auto p-0 sm:p-0">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-700">
              <tr>
                {[
                  "Date",
                  "Trigger",
                  "Salary",
                  "To wallets",
                  "To beneficiaries",
                  "Remaining",
                  "Status",
                  "",
                ].map((h) => (
                  <th key={h} className="px-4 py-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {executions.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {e.startedAt.toLocaleString("en-NG", {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: user.timezone,
                    })}
                  </td>
                  <td className="px-4 py-3">{triggerLabel(e.trigger)}</td>
                  <td className="px-4 py-3 tabular-nums">{formatNaira(e.baseAmountKobo)}</td>
                  <td className="px-4 py-3 tabular-nums">{formatNaira(e.totalToWalletsKobo)}</td>
                  <td className="px-4 py-3 tabular-nums">
                    {formatNaira(e.totalToBeneficiariesKobo)}
                  </td>
                  <td className="px-4 py-3 tabular-nums">{formatNaira(e.remainingKobo)}</td>
                  <td className="px-4 py-3">
                    <StatusChip status={e.status} />
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/split-rules/history/${e.id}`}
                      className="font-medium text-primary-700 underline-offset-4 hover:underline"
                    >
                      Details
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
