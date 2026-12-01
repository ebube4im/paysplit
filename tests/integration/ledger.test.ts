import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  ensurePlatformAccount,
  ensureUserSalaryAccount,
  ensureWalletAccount,
  findUnbalancedTransactions,
  getBalance,
  postTransaction,
  postings,
} from "@/server/core/ledger";
import { recordSalaryPayment } from "@/server/core/payins";
import { auditLogs, ledgerEntries, ledgerTransactions } from "@/server/db/schema";
import { writeAudit } from "@/server/security/audit";
import { createUser, createWallet, expectDbError, hasTestDb, naira, ref, testDb } from "./helpers";

describe.skipIf(!hasTestDb)("double-entry ledger (database guarantees)", () => {
  it("posts balanced transactions and derives balances from entries", async () => {
    const db = testDb();
    const u = await createUser(db);
    const w = await createWallet(db, u.id);
    await recordSalaryPayment(db, {
      userId: u.id,
      amountKobo: naira(500_000),
      provider: "test",
      providerReference: ref("pay"),
      receivedAt: new Date(),
    });
    const salary = await ensureUserSalaryAccount(db, u.id);
    const wallet = await ensureWalletAccount(db, u.id, w.id);
    await db.transaction((tx) =>
      postTransaction(tx, {
        reference: ref("alloc"),
        kind: "wallet_allocation",
        description: "test",
        userId: u.id,
        entries: postings.walletAllocation(salary, wallet, naira(120_000)),
      }),
    );
    expect(await getBalance(db, salary)).toBe(naira(380_000));
    expect(await getBalance(db, wallet)).toBe(naira(120_000));
  });

  it("is idempotent by reference: posting twice writes one set of entries", async () => {
    const db = testDb();
    const u = await createUser(db);
    const cash = await ensurePlatformAccount(db, "provider_cash");
    const salary = await ensureUserSalaryAccount(db, u.id);
    const reference = ref("dup");
    const input = {
      reference,
      kind: "salary_in" as const,
      description: "dup",
      userId: u.id,
      entries: postings.salaryIn(cash, salary, naira(10)),
    };
    const first = await db.transaction((tx) => postTransaction(tx, input));
    const second = await db.transaction((tx) => postTransaction(tx, input));
    expect(first.created).toBe(true);
    expect(second).toEqual({ txnId: first.txnId, created: false });
    const entries = await db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.txnId, first.txnId));
    expect(entries).toHaveLength(2);
    expect(await getBalance(db, salary)).toBe(naira(10));
  });

  it("the DATABASE rejects an unbalanced transaction at commit (even bypassing app code)", async () => {
    const db = testDb();
    const u = await createUser(db);
    const cash = await ensurePlatformAccount(db, "provider_cash");
    const salary = await ensureUserSalaryAccount(db, u.id);
    const reference = ref("unbalanced");
    await expect(
      db.transaction(async (tx) => {
        const [t] = await tx
          .insert(ledgerTransactions)
          .values({ reference, kind: "salary_in", description: "bad", userId: u.id })
          .returning();
        await tx.insert(ledgerEntries).values([
          { txnId: t.id, accountId: cash, direction: "debit", amountKobo: 1000n },
          { txnId: t.id, accountId: salary, direction: "credit", amountKobo: 999n },
        ]);
      }),
    ).rejects.toThrow(/unbalanced/);
    const rows = await db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.reference, reference));
    expect(rows).toHaveLength(0); // rolled back
  });

  it("ledger entries and transactions are immutable (UPDATE / DELETE blocked)", async () => {
    const db = testDb();
    const u = await createUser(db);
    const { salaryPaymentId } = await recordSalaryPayment(db, {
      userId: u.id,
      amountKobo: naira(1),
      provider: "test",
      providerReference: ref("imm"),
      receivedAt: new Date(),
    });
    const [txn] = await db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.salaryPaymentId, salaryPaymentId));
    await expectDbError(
      db.update(ledgerEntries).set({ amountKobo: 1n }).where(eq(ledgerEntries.txnId, txn.id)),
      /immutable/,
    );
    await expectDbError(
      db.delete(ledgerEntries).where(eq(ledgerEntries.txnId, txn.id)),
      /immutable/,
    );
    await expectDbError(
      db
        .update(ledgerTransactions)
        .set({ description: "x" })
        .where(eq(ledgerTransactions.id, txn.id)),
      /immutable/,
    );
    await expectDbError(db.execute(sql`truncate ledger_entries cascade`), /immutable/);
  });

  it("user balances can never go negative (DB constraint)", async () => {
    const db = testDb();
    const u = await createUser(db);
    const w = await createWallet(db, u.id);
    const salary = await ensureUserSalaryAccount(db, u.id);
    const wallet = await ensureWalletAccount(db, u.id, w.id);
    await expect(
      db.transaction((tx) =>
        postTransaction(tx, {
          reference: ref("overdraw"),
          kind: "wallet_allocation",
          description: "overdraw",
          userId: u.id,
          entries: postings.walletAllocation(salary, wallet, naira(1)),
        }),
      ),
    ).rejects.toThrow(/negative/);
  });

  it("audit log is append-only", async () => {
    const db = testDb();
    await writeAudit(db, {
      actorRole: "system",
      action: "test.append_only",
      metadata: { bvn: "22222222222" },
    });
    const [row] = await db.select().from(auditLogs).where(eq(auditLogs.action, "test.append_only"));
    expect(JSON.stringify(row.metadata)).not.toContain("22222222222"); // PII redacted
    await expectDbError(db.delete(auditLogs).where(eq(auditLogs.id, row.id)), /append-only/);
  });

  it("every transaction in the ledger balances", async () => {
    expect(await findUnbalancedTransactions(testDb())).toEqual([]);
  });
});
