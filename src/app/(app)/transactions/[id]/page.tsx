import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { Card, StatusChip } from "@/components/ui-kit";
import { getCurrentUser } from "@/server/auth/session";
import { DomainError } from "@/server/core/errors";
import { formatNaira } from "@/server/core/money";
import { getDb } from "@/server/db";
import { getTransaction } from "@/server/services/transactions";

export const metadata: Metadata = { title: "Receipt" };

/** Printable receipt (browser "Save as PDF" produces the PDF). */
export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const { id } = await params;
  const t = await getTransaction(getDb(), user.id, id).catch((e) => {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const rows: [string, React.ReactNode][] = [
    [
      "Reference",
      <span key="r" className="font-mono">
        {t.transferReference ?? t.reference}
      </span>,
    ],
    [
      "Type",
      <span key="t" className="capitalize">
        {t.type}
      </span>,
    ],
    [
      "Amount",
      <strong key="a" className="tabular-nums">
        {t.flow === "in" ? "+" : "−"}
        {formatNaira(t.amountKobo)}
      </strong>,
    ],
    [
      "Status",
      <StatusChip
        key="s"
        status={t.status === "Successful" ? "success" : t.status.toLowerCase()}
      />,
    ],
    [
      "Date",
      t.createdAt.toLocaleString("en-NG", {
        dateStyle: "full",
        timeStyle: "short",
        timeZone: user.timezone,
      }),
    ],
    ["Source", t.flow === "in" ? "Employer salary pay-in" : "Your PaySplit salary account"],
    ["Destination", t.counterparty ?? "Your PaySplit salary account"],
    ["Rule", t.ruleName ?? "—"],
    ["Description", t.description],
    ["Fees", formatNaira(0n)],
  ];
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link
          href="/transactions"
          className="text-sm font-medium text-primary-700 underline-offset-4 hover:underline"
        >
          Back to transactions
        </Link>
        <PrintButton />
      </div>
      <Card className="space-y-4">
        <div>
          <p className="text-lg font-bold text-primary-900">PaySplit</p>
          <h1 className="text-xl font-semibold">Transaction receipt</h1>
          <p className="text-sm text-gray-700">
            Issued to {user.firstName} {user.lastName}
          </p>
        </div>
        <dl className="divide-y text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="grid grid-cols-3 gap-2 py-2.5">
              <dt className="text-gray-700">{k}</dt>
              <dd className="col-span-2">{v}</dd>
            </div>
          ))}
        </dl>
        {t.executionId && (
          <Link
            href={`/split-rules/history/${t.executionId}`}
            className="text-sm font-medium text-primary-700 underline-offset-4 hover:underline print:hidden"
          >
            View the split this belongs to
          </Link>
        )}
      </Card>
    </div>
  );
}
