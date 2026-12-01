import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getSalaryBalance } from "@/server/core/ledger";
import { recordSalaryPayment } from "@/server/core/payins";
import { runSplit } from "@/server/core/executions";
import { splitExecutions, users } from "@/server/db/schema";
import { runDailyJob } from "@/server/services/cron";
import { listTransactions, statement, statementCsv } from "@/server/services/transactions";
import { FakePaymentProvider } from "@/server/testing/fake-payment-provider";
import {
  PII_KEY,
  createBeneficiary,
  createRule,
  createUser,
  createWallet,
  hasTestDb,
  naira,
  ref,
  testDb,
} from "./helpers";

describe.skipIf(!hasTestDb)("transactions, statements and the daily job", () => {
  it("statement totals reconcile to the ledger balance", async () => {
    const db = testDb();
    const u = await createUser(db);
    const w = await createWallet(db, u.id);
    const b = await createBeneficiary(db, u.id);
    await createRule(db, u.id, { wallet: w, percent: 10, priority: 1 });
    await createRule(db, u.id, { beneficiary: b, fixedNaira: 50_000, priority: 2 });
    await recordSalaryPayment(db, {
      userId: u.id,
      amountKobo: naira(300_000),
      provider: "test",
      providerReference: ref(),
      receivedAt: new Date(),
    });
    const provider = new FakePaymentProvider();
    provider.defaultInitiate = "failed"; // include a reversal line
    await runSplit(
      { db, provider, piiKey: PII_KEY },
      { userId: u.id, trigger: "manual", idempotencyKey: randomUUID() },
    );

    const from = new Date(Date.now() - 86_400_000);
    const to = new Date(Date.now() + 86_400_000);
    const s = await statement(db, u.id, from, to);
    expect(s.openingKobo).toBe(0n);
    expect(s.closingKobo).toBe(await getSalaryBalance(db, u.id));
    expect(s.closingKobo).toBe(naira(270_000)); // 300k - 30k wallet; failed transfer reversed
    // Postings made in one DB transaction share a timestamp, so compare the set of lines.
    expect(s.lines.map((l) => l.type).sort()).toEqual(["reversal", "salary", "transfer", "wallet"]);
    expect(s.lines.at(-1)?.balanceAfterKobo).toBe(s.closingKobo);

    const csv = statementCsv(s, from, to);
    expect(csv).toContain('"Closing balance (NGN)","270000.00"');
    const txns = await listTransactions(db, u.id, { type: "transfer" });
    expect(txns).toHaveLength(1);
    expect(txns[0].status).toBe("Failed");
  });

  it("another user's transactions are invisible (IDOR)", async () => {
    const db = testDb();
    const a = await createUser(db);
    const b = await createUser(db);
    await recordSalaryPayment(db, {
      userId: a.id,
      amountKobo: naira(1000),
      provider: "test",
      providerReference: ref(),
      receivedAt: new Date(),
    });
    expect(await listTransactions(db, b.id)).toHaveLength(0);
  });

  it("daily job runs a missed split once (salary arrived before KYC approval)", async () => {
    const db = testDb();
    const u = await createUser(db, { verified: false });
    const w = await createWallet(db, u.id);
    await createRule(db, u.id, { wallet: w, percent: 50, priority: 1 });
    await recordSalaryPayment(db, {
      userId: u.id,
      amountKobo: naira(100_000),
      provider: "test",
      providerReference: ref(),
      receivedAt: new Date(),
    });
    await db.update(users).set({ kycStatus: "approved", kycTier: 1 }).where(eq(users.id, u.id));

    const deps = {
      db,
      provider: new FakePaymentProvider(),
      email: null,
      appUrl: "https://app.test",
    };
    const first = await runDailyJob(deps);
    const second = await runDailyJob(deps);
    expect(first.missedRuns).toBeGreaterThanOrEqual(1);
    const execs = await db.select().from(splitExecutions).where(eq(splitExecutions.userId, u.id));
    expect(execs).toHaveLength(1);
    expect(second.errors).toBe(0);
  });
});
