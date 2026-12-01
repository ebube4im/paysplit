import type { Metadata } from "next";
import { ArrowLeftRight, Download } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";
import { Card, StatusChip } from "@/components/ui-kit";
import { getCurrentUser } from "@/server/auth/session";
import { formatNaira } from "@/server/core/money";
import { getDb } from "@/server/db";
import { type TxnType, listTransactions } from "@/server/services/transactions";

export const metadata: Metadata = { title: "Transactions" };

const TYPES: [TxnType | "", string][] = [
  ["", "All"],
  ["salary", "Salary"],
  ["wallet", "Wallets"],
  ["transfer", "Beneficiaries"],
  ["reversal", "Reversals"],
];

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; q?: string; from?: string; to?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const sp = await searchParams;
  const type = (TYPES.find(([t]) => t === sp.type)?.[0] || undefined) as TxnType | undefined;
  const iso = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const from = iso(sp.from);
  const to = iso(sp.to);
  const rows = await listTransactions(getDb(), user.id, {
    type,
    q: sp.q?.slice(0, 100) || undefined,
    from: from ? new Date(`${from}T00:00:00+01:00`) : undefined,
    to: to ? new Date(new Date(`${to}T00:00:00+01:00`).getTime() + 86_400_000) : undefined,
  });
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 8)}01`;

  return (
    <>
      <PageHeader
        title="Transactions"
        description="Every movement on your salary account, straight from the ledger."
        actions={
          <a
            href={`/api/v1/statements?from=${from ?? monthStart}&to=${to ?? today}&format=csv`}
            className="inline-flex h-9 items-center gap-2 rounded-md border bg-white px-4 text-sm font-medium hover:bg-gray-50"
          >
            <Download className="size-4" aria-hidden="true" /> Statement (CSV)
          </a>
        }
      />
      <form className="mb-4 flex flex-wrap items-end gap-2" role="search">
        <div className="flex flex-col gap-1">
          <label htmlFor="t-type" className="text-xs font-medium">
            Type
          </label>
          <select
            id="t-type"
            name="type"
            defaultValue={type ?? ""}
            className="h-10 rounded-md border bg-white px-3 text-sm"
          >
            {TYPES.map(([v, l]) => (
              <option key={l} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="t-from" className="text-xs font-medium">
            From
          </label>
          <input
            id="t-from"
            type="date"
            name="from"
            defaultValue={from}
            className="h-10 rounded-md border bg-white px-3 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="t-to" className="text-xs font-medium">
            To
          </label>
          <input
            id="t-to"
            type="date"
            name="to"
            defaultValue={to}
            className="h-10 rounded-md border bg-white px-3 text-sm"
          />
        </div>
        <div className="flex flex-1 flex-col gap-1">
          <label htmlFor="t-q" className="text-xs font-medium">
            Search
          </label>
          <input
            id="t-q"
            name="q"
            defaultValue={sp.q}
            placeholder="Reference or description"
            className="h-10 min-w-48 rounded-md border bg-white px-3 text-sm"
          />
        </div>
        <button className="h-10 rounded-md bg-primary-700 px-4 text-sm font-medium text-white">
          Apply
        </button>
      </form>

      {rows.length === 0 ? (
        <EmptyState
          icon={ArrowLeftRight}
          title="No transactions yet"
          description="Salary pay-ins, wallet allocations and beneficiary transfers will be listed here."
        />
      ) : (
        <Card className="overflow-x-auto p-0 sm:p-0">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-700">
              <tr>
                {["Date", "Description", "Type", "Status", "Amount", ""].map((h) => (
                  <th key={h} className="px-4 py-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {r.createdAt.toLocaleString("en-NG", {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: user.timezone,
                    })}
                  </td>
                  <td className="px-4 py-3">
                    {r.description}
                    <span className="block font-mono text-xs text-gray-700">
                      {r.transferReference ?? r.reference}
                    </span>
                  </td>
                  <td className="px-4 py-3 capitalize">{r.type}</td>
                  <td className="px-4 py-3">
                    <StatusChip
                      status={
                        r.status.toLowerCase() === "successful" ? "success" : r.status.toLowerCase()
                      }
                    />
                  </td>
                  <td
                    className={`px-4 py-3 font-medium tabular-nums ${r.flow === "in" ? "text-success-strong" : ""}`}
                  >
                    {r.flow === "in" ? "+" : "−"}
                    {formatNaira(r.amountKobo)}
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/transactions/${r.id}`}
                      className="font-medium text-primary-700 underline-offset-4 hover:underline"
                    >
                      Receipt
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
