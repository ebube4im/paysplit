/**
 * Transaction history, receipts and statements (FR-22, FR-23). Everything is read from the
 * ledger, so statement totals always reconcile to the derived balances.
 */
import { and, desc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { DomainError } from "@/server/core/errors";
import { ensureUserSalaryAccount } from "@/server/core/ledger";
import { koboToDecimalString } from "@/server/core/money";
import { displayTransferStatus } from "@/server/core/transfers";
import type { DbOrTx } from "@/server/db";
import {
  beneficiaries,
  ledgerEntries,
  ledgerTransactions,
  splitAllocations,
  transfers,
} from "@/server/db/schema";

export type TxnType = "salary" | "wallet" | "transfer" | "reversal";

const KIND_TO_TYPE: Record<string, TxnType> = {
  salary_in: "salary",
  wallet_allocation: "wallet",
  wallet_to_salary: "wallet",
  beneficiary_transfer_initiated: "transfer",
  beneficiary_transfer_settled: "transfer",
  beneficiary_transfer_reversed: "reversal",
  reversal: "reversal",
  fee: "reversal",
};

const TYPE_TO_KINDS: Record<TxnType, string[]> = {
  salary: ["salary_in"],
  wallet: ["wallet_allocation", "wallet_to_salary"],
  transfer: ["beneficiary_transfer_initiated"],
  reversal: ["beneficiary_transfer_reversed", "reversal"],
};

export interface TxnFilters {
  type?: TxnType;
  from?: Date;
  to?: Date;
  q?: string;
}

/**
 * User-facing transactions = ledger transactions that touch the user's salary account
 * (settlement postings move platform accounts only, so they appear as the transfer's status).
 */
export async function listTransactions(db: DbOrTx, userId: string, f: TxnFilters = {}) {
  const salary = await ensureUserSalaryAccount(db, userId);
  const rows = await db
    .select({
      id: ledgerTransactions.id,
      reference: ledgerTransactions.reference,
      kind: ledgerTransactions.kind,
      description: ledgerTransactions.description,
      createdAt: ledgerTransactions.createdAt,
      executionId: ledgerTransactions.executionId,
      transferId: ledgerTransactions.transferId,
      direction: ledgerEntries.direction,
      amountKobo: ledgerEntries.amountKobo,
      transferStatus: transfers.status,
      transferReference: transfers.reference,
      beneficiaryName: beneficiaries.name,
      destinationName: splitAllocations.destinationName,
      ruleName: splitAllocations.ruleName,
    })
    .from(ledgerTransactions)
    .innerJoin(
      ledgerEntries,
      and(eq(ledgerEntries.txnId, ledgerTransactions.id), eq(ledgerEntries.accountId, salary)),
    )
    .leftJoin(transfers, eq(transfers.id, ledgerTransactions.transferId))
    .leftJoin(beneficiaries, eq(beneficiaries.id, transfers.beneficiaryId))
    .leftJoin(splitAllocations, eq(splitAllocations.id, ledgerTransactions.allocationId))
    .where(
      and(
        eq(ledgerTransactions.userId, userId),
        f.type ? inArray(ledgerTransactions.kind, TYPE_TO_KINDS[f.type] as never[]) : undefined,
        f.from ? gte(ledgerTransactions.createdAt, f.from) : undefined,
        f.to ? lt(ledgerTransactions.createdAt, f.to) : undefined,
        f.q
          ? or(
              ilike(ledgerTransactions.reference, `%${f.q}%`),
              ilike(ledgerTransactions.description, `%${f.q}%`),
            )
          : undefined,
      ),
    )
    .orderBy(desc(ledgerTransactions.createdAt), desc(ledgerTransactions.reference))
    .limit(500);

  return rows.map((r) => ({
    ...r,
    type: KIND_TO_TYPE[r.kind] ?? "reversal",
    // Salary account is credit-normal: credit = money in.
    flow: r.direction === "credit" ? ("in" as const) : ("out" as const),
    status:
      r.kind === "beneficiary_transfer_initiated" && r.transferStatus
        ? displayTransferStatus(r.transferStatus)
        : "Successful",
    counterparty:
      r.beneficiaryName ?? r.destinationName ?? (r.kind === "salary_in" ? "Salary pay-in" : null),
  }));
}

export async function getTransaction(db: DbOrTx, userId: string, id: string) {
  const all = await listTransactions(db, userId);
  const t = all.find((x) => x.id === id);
  if (!t) throw new DomainError("NOT_FOUND", "Transaction not found");
  return t;
}

/** Salary-account statement for [from, to): opening + in - out = closing, from the ledger. */
export async function statement(db: DbOrTx, userId: string, from: Date, to: Date) {
  const salary = await ensureUserSalaryAccount(db, userId);
  const [opening] = await db.execute<{ bal: string }>(sql`
    select coalesce(sum(case when direction = 'credit' then amount_kobo else -amount_kobo end), 0)::text as bal
    from ledger_entries where account_id = ${salary} and created_at < ${from.toISOString()}`);
  const rows = (await listTransactions(db, userId, { from, to })).reverse();
  let moneyIn = 0n;
  let moneyOut = 0n;
  let running = BigInt(opening.bal);
  const lines = rows.map((r) => {
    if (r.flow === "in") moneyIn += r.amountKobo;
    else moneyOut += r.amountKobo;
    running += r.flow === "in" ? r.amountKobo : -r.amountKobo;
    return { ...r, balanceAfterKobo: running };
  });
  const openingKobo = BigInt(opening.bal);
  return { openingKobo, moneyIn, moneyOut, closingKobo: openingKobo + moneyIn - moneyOut, lines };
}

function csvCell(v: string) {
  // Quote and neutralise spreadsheet formula injection.
  const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function statementCsv(s: Awaited<ReturnType<typeof statement>>, from: Date, to: Date) {
  const head = [
    ["PaySplit salary account statement"],
    ["Period", `${from.toISOString().slice(0, 10)} to ${to.toISOString().slice(0, 10)}`],
    ["Opening balance (NGN)", koboToDecimalString(s.openingKobo)],
    ["Total in (NGN)", koboToDecimalString(s.moneyIn)],
    ["Total out (NGN)", koboToDecimalString(s.moneyOut)],
    ["Closing balance (NGN)", koboToDecimalString(s.closingKobo)],
    [],
    [
      "Date",
      "Reference",
      "Type",
      "Description",
      "Counterparty",
      "Status",
      "In (NGN)",
      "Out (NGN)",
      "Balance (NGN)",
    ],
  ];
  const body = s.lines.map((l) => [
    l.createdAt.toISOString(),
    l.reference,
    l.type,
    l.description,
    l.counterparty ?? "",
    l.status,
    l.flow === "in" ? koboToDecimalString(l.amountKobo) : "",
    l.flow === "out" ? koboToDecimalString(l.amountKobo) : "",
    koboToDecimalString(l.balanceAfterKobo),
  ]);
  return [...head, ...body].map((row) => row.map((c) => csvCell(String(c))).join(",")).join("\r\n");
}
