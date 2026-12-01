/**
 * Double-entry ledger (PLAN.md §5).
 *
 * - Every money movement is a ledger transaction with ≥2 entries where Σdebits = Σcredits.
 *   This is checked here AND by a deferred constraint trigger in Postgres.
 * - Entries are immutable (DB trigger). Corrections are new reversing transactions.
 * - Balances are DERIVED from entries (view `account_balances`), never stored.
 * - Postings are idempotent by `reference`: posting the same reference twice is a no-op.
 *
 * Accounts: per user `user_salary` (liability) and one `user_wallet` per wallet (liability);
 * platform `provider_cash` (asset), `transfers_in_flight` (clearing liability), `fees`.
 */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { DbOrTx } from "@/server/db";
import { ledgerAccounts, ledgerEntries, ledgerTransactions } from "@/server/db/schema";
import { DomainError } from "./errors";
import type { Kobo } from "./money";

export type Direction = "debit" | "credit";
export type LedgerAccountType =
  | "user_salary"
  | "user_wallet"
  | "transfers_in_flight"
  | "provider_cash"
  | "external_payouts"
  | "fees";
export type LedgerTxnKind = (typeof ledgerTransactions.$inferInsert)["kind"];

export interface Posting {
  accountId: string;
  direction: Direction;
  amountKobo: Kobo;
}

export interface PostTransactionInput {
  reference: string;
  kind: LedgerTxnKind;
  description: string;
  userId?: string | null;
  executionId?: string | null;
  allocationId?: string | null;
  transferId?: string | null;
  salaryPaymentId?: string | null;
  reversesTxnId?: string | null;
  entries: Posting[];
}

const NORMAL_BALANCE: Record<LedgerAccountType, Direction> = {
  user_salary: "credit",
  user_wallet: "credit",
  transfers_in_flight: "credit",
  provider_cash: "debit",
  external_payouts: "debit",
  fees: "credit",
};

/** Pure validation, also used by tests. Throws on any malformed posting set. */
export function assertBalanced(entries: Posting[]): void {
  if (entries.length < 2)
    throw new DomainError("VALIDATION", "a ledger transaction needs ≥2 entries");
  let debits = 0n;
  let credits = 0n;
  for (const e of entries) {
    if (typeof e.amountKobo !== "bigint" || e.amountKobo <= 0n) {
      throw new DomainError("VALIDATION", "ledger entry amounts must be positive bigint kobo");
    }
    if (e.direction === "debit") debits += e.amountKobo;
    else credits += e.amountKobo;
  }
  if (debits !== credits) {
    throw new DomainError("VALIDATION", `unbalanced ledger transaction: ${debits} != ${credits}`);
  }
}

/**
 * Post a balanced transaction. Must be called inside the same DB transaction as the business
 * state change it records. Returns `created: false` if the reference was already posted.
 */
export async function postTransaction(
  db: DbOrTx,
  input: PostTransactionInput,
): Promise<{ txnId: string; created: boolean }> {
  assertBalanced(input.entries);
  const inserted = await db
    .insert(ledgerTransactions)
    .values({
      reference: input.reference,
      kind: input.kind,
      description: input.description,
      userId: input.userId ?? null,
      executionId: input.executionId ?? null,
      allocationId: input.allocationId ?? null,
      transferId: input.transferId ?? null,
      salaryPaymentId: input.salaryPaymentId ?? null,
      reversesTxnId: input.reversesTxnId ?? null,
    })
    .onConflictDoNothing({ target: ledgerTransactions.reference })
    .returning({ id: ledgerTransactions.id });

  if (inserted.length === 0) {
    const [existing] = await db
      .select({ id: ledgerTransactions.id })
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.reference, input.reference));
    return { txnId: existing.id, created: false };
  }

  const txnId = inserted[0].id;
  await db.insert(ledgerEntries).values(
    input.entries.map((e) => ({
      txnId,
      accountId: e.accountId,
      direction: e.direction,
      amountKobo: e.amountKobo,
    })),
  );
  return { txnId, created: true };
}

// ---------------------------------------------------------------- accounts

export async function ensurePlatformAccount(
  db: DbOrTx,
  type: Exclude<LedgerAccountType, "user_salary" | "user_wallet">,
): Promise<string> {
  await db
    .insert(ledgerAccounts)
    .values({ type, normalBalance: NORMAL_BALANCE[type] })
    .onConflictDoNothing();
  const [row] = await db
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .where(and(eq(ledgerAccounts.type, type), isNull(ledgerAccounts.ownerUserId)));
  return row.id;
}

export async function ensureUserSalaryAccount(db: DbOrTx, userId: string): Promise<string> {
  await db
    .insert(ledgerAccounts)
    .values({ type: "user_salary", ownerUserId: userId, normalBalance: "credit" })
    .onConflictDoNothing();
  const [row] = await db
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .where(and(eq(ledgerAccounts.type, "user_salary"), eq(ledgerAccounts.ownerUserId, userId)));
  return row.id;
}

export async function ensureWalletAccount(
  db: DbOrTx,
  userId: string,
  walletId: string,
): Promise<string> {
  await db
    .insert(ledgerAccounts)
    .values({ type: "user_wallet", ownerUserId: userId, walletId, normalBalance: "credit" })
    .onConflictDoNothing();
  const [row] = await db
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .where(eq(ledgerAccounts.walletId, walletId));
  return row.id;
}

// ---------------------------------------------------------------- balances (derived)

export async function getBalance(db: DbOrTx, accountId: string): Promise<Kobo> {
  const rows = await db.execute<{ balance_kobo: string }>(
    sql`select balance_kobo::text as balance_kobo from account_balances where account_id = ${accountId}`,
  );
  return rows.length ? BigInt(rows[0].balance_kobo) : 0n;
}

export async function getBalances(db: DbOrTx, accountIds: string[]): Promise<Map<string, Kobo>> {
  const out = new Map<string, Kobo>(accountIds.map((id) => [id, 0n]));
  if (!accountIds.length) return out;
  const rows = await db.execute<{ account_id: string; balance_kobo: string }>(
    sql`select account_id, balance_kobo::text as balance_kobo from account_balances
        where account_id in (${sql.join(
          accountIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})`,
  );
  for (const r of rows) out.set(r.account_id, BigInt(r.balance_kobo));
  return out;
}

export async function getSalaryBalance(db: DbOrTx, userId: string): Promise<Kobo> {
  const accountId = await ensureUserSalaryAccount(db, userId);
  return getBalance(db, accountId);
}

/** Global integrity check: every transaction balances. Returns the unbalanced txn ids. */
export async function findUnbalancedTransactions(db: DbOrTx): Promise<string[]> {
  const rows = await db.execute<{ txn_id: string }>(sql`
    select txn_id from ledger_entries
    group by txn_id
    having sum(case when direction = 'debit' then amount_kobo else 0 end)
        <> sum(case when direction = 'credit' then amount_kobo else 0 end)`);
  return rows.map((r) => r.txn_id);
}

export async function getEntriesForTransactions(db: DbOrTx, txnIds: string[]) {
  if (!txnIds.length) return [];
  return db.select().from(ledgerEntries).where(inArray(ledgerEntries.txnId, txnIds));
}

// ---------------------------------------------------------------- standard postings (§5 table)

export const postings = {
  /** Salary confirmed: Dr provider_cash / Cr user_salary */
  salaryIn: (providerCash: string, userSalary: string, amountKobo: Kobo): Posting[] => [
    { accountId: providerCash, direction: "debit", amountKobo },
    { accountId: userSalary, direction: "credit", amountKobo },
  ],
  /** Allocation to wallet: Dr user_salary / Cr user_wallet */
  walletAllocation: (userSalary: string, userWallet: string, amountKobo: Kobo): Posting[] => [
    { accountId: userSalary, direction: "debit", amountKobo },
    { accountId: userWallet, direction: "credit", amountKobo },
  ],
  /** Beneficiary transfer initiated: Dr user_salary / Cr transfers_in_flight */
  transferInitiated: (userSalary: string, inFlight: string, amountKobo: Kobo): Posting[] => [
    { accountId: userSalary, direction: "debit", amountKobo },
    { accountId: inFlight, direction: "credit", amountKobo },
  ],
  /** Transfer succeeded: Dr transfers_in_flight / Cr provider_cash */
  transferSettled: (inFlight: string, providerCash: string, amountKobo: Kobo): Posting[] => [
    { accountId: inFlight, direction: "debit", amountKobo },
    { accountId: providerCash, direction: "credit", amountKobo },
  ],
  /** Transfer failed/reversed: Dr transfers_in_flight / Cr user_salary (funds return) */
  transferReversed: (inFlight: string, userSalary: string, amountKobo: Kobo): Posting[] => [
    { accountId: inFlight, direction: "debit", amountKobo },
    { accountId: userSalary, direction: "credit", amountKobo },
  ],
  /**
   * Settled transfer later reversed by the bank: money comes back to the provider balance
   * and to the user's salary account: Dr provider_cash / Cr user_salary.
   */
  settledTransferReturned: (
    providerCash: string,
    userSalary: string,
    amountKobo: Kobo,
  ): Posting[] => [
    { accountId: providerCash, direction: "debit", amountKobo },
    { accountId: userSalary, direction: "credit", amountKobo },
  ],
  /** Wallet -> salary account: Dr user_wallet / Cr user_salary */
  walletToSalary: (userWallet: string, userSalary: string, amountKobo: Kobo): Posting[] => [
    { accountId: userWallet, direction: "debit", amountKobo },
    { accountId: userSalary, direction: "credit", amountKobo },
  ],
};
