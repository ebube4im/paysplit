import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { Card, StatusChip } from "@/components/ui-kit";
import { triggerLabel } from "@/lib/labels";
import { getCurrentUser } from "@/server/auth/session";
import { DomainError } from "@/server/core/errors";
import { bpsToPercentString, formatNaira } from "@/server/core/money";
import { getDb } from "@/server/db";
import { getExecution } from "@/server/services/executions";

export const metadata: Metadata = { title: "Split details" };

export default async function ExecutionPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const { id } = await params;
  const e = await getExecution(getDb(), user.id, id).catch((err) => {
    if (err instanceof DomainError && err.code === "NOT_FOUND") notFound();
    throw err;
  });

  return (
    <>
      <PageHeader
        title="Split details"
        description={`${triggerLabel(e.trigger)} · ${e.startedAt.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: user.timezone })} · ref ${e.reference}`}
        actions={
          <Link
            href="/split-rules"
            className="text-sm font-medium text-primary-700 underline-offset-4 hover:underline"
          >
            Back to rules
          </Link>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          ["Salary (base)", formatNaira(e.baseAmountKobo)],
          ["Available at start", formatNaira(e.availableAtStartKobo)],
          ["To wallets", formatNaira(e.totalToWalletsKobo)],
          ["To beneficiaries", formatNaira(e.totalToBeneficiariesKobo)],
          ["Remaining", formatNaira(e.remainingKobo)],
        ].map(([k, v]) => (
          <Card key={k} className="p-4 sm:p-4">
            <p className="text-xs text-gray-700">{k}</p>
            <p className="text-lg font-semibold tabular-nums">{v}</p>
          </Card>
        ))}
      </div>
      <p className="mb-3 flex items-center gap-2 text-sm">
        Overall status: <StatusChip status={e.status} />
      </p>
      <Card className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-700">
            <tr>
              {[
                "Priority",
                "Rule",
                "Destination",
                "Rule value",
                "Requested",
                "Allocated",
                "Available before",
                "Status",
                "Transfer",
              ].map((h) => (
                <th key={h} className="px-4 py-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {e.allocations.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-3">{a.priority}</td>
                <td className="px-4 py-3">{a.ruleName}</td>
                <td className="px-4 py-3">
                  {a.destinationName}{" "}
                  <span className="text-xs text-gray-700">({a.destinationType})</span>
                </td>
                <td className="px-4 py-3">
                  {a.method === "fixed"
                    ? formatNaira(a.amountKobo ?? 0n)
                    : `${bpsToPercentString(a.percentBps ?? 0)}%`}
                </td>
                <td className="px-4 py-3 tabular-nums">{formatNaira(a.requestedKobo)}</td>
                <td className="px-4 py-3 tabular-nums">{formatNaira(a.allocatedKobo)}</td>
                <td className="px-4 py-3 tabular-nums">{formatNaira(a.availableBeforeKobo)}</td>
                <td className="px-4 py-3">
                  <StatusChip status={a.status} />
                  {a.skipReason && a.status !== "skipped_insufficient_funds" && (
                    <p className="mt-1 text-xs text-gray-700">{a.skipReason}</p>
                  )}
                </td>
                <td className="px-4 py-3 text-xs">
                  {a.transfer ? (
                    <>
                      <StatusChip status={a.transfer.status} />
                      <p className="mt-1 font-mono">{a.transfer.reference}</p>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
