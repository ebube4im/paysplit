import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { DomainError } from "@/server/core/errors";
import { planSplit, runSplit } from "@/server/core/executions";
import {
  ensureUserSalaryAccount,
  ensureWalletAccount,
  findUnbalancedTransactions,
  getBalance,
} from "@/server/core/ledger";
import { recordSalaryPayment } from "@/server/core/payins";
import { salaryPayments, splitAllocations, splitExecutions, transfers } from "@/server/db/schema";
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

async function payIn(userId: string, amountNaira: number, providerReference = ref("pay")) {
  return recordSalaryPayment(testDb(), {
    userId,
    amountKobo: naira(amountNaira),
    provider: "test",
    providerReference,
    receivedAt: new Date(),
  });
}

function deps(provider = new FakePaymentProvider()) {
  return { db: testDb(), provider, piiKey: PII_KEY };
}

/** Salary ₦500k; 4 rules where the 3rd cannot be funded and must be skipped. */
async function scenario() {
  const db = testDb();
  const u = await createUser(db);
  const savings = await createWallet(db, u.id, "Savings");
  const car = await createWallet(db, u.id, "Car");
  const mum = await createBeneficiary(db, u.id, "Mum");
  const landlord = await createBeneficiary(db, u.id, "Landlord", "0987654321");
  await createRule(db, u.id, { wallet: savings, percent: 20, priority: 1 }); // 100k
  await createRule(db, u.id, { beneficiary: mum, fixedNaira: 100_000, priority: 2 }); // 100k
  await createRule(db, u.id, { wallet: car, fixedNaira: 450_000, priority: 3 }); // skip
  await createRule(db, u.id, { beneficiary: landlord, percent: 10, priority: 4 }); // 50k
  return { u, savings, car, mum, landlord };
}

describe.skipIf(!hasTestDb)("split executions", () => {
  it("automatic split: allocates by priority, skips what does not fit, continues, keeps remainder", async () => {
    const db = testDb();
    const { u, savings, car } = await scenario();
    const { salaryPaymentId } = await payIn(u.id, 500_000);
    const provider = new FakePaymentProvider();

    const r = await runSplit(deps(provider), {
      userId: u.id,
      trigger: "automatic",
      salaryPaymentId,
      idempotencyKey: `auto:${salaryPaymentId}`,
    });
    expect(r.created).toBe(true);
    expect(r.status).toBe("partially_completed"); // transfers succeeded, one rule skipped

    const allocs = await db
      .select()
      .from(splitAllocations)
      .where(eq(splitAllocations.executionId, r.executionId))
      .orderBy(splitAllocations.executionOrder);
    expect(allocs.map((a) => [a.destinationName, a.status, a.allocatedKobo])).toEqual([
      ["Savings", "success", naira(100_000)],
      ["Mum", "success", naira(100_000)],
      ["Car", "skipped_insufficient_funds", 0n],
      ["Landlord", "success", naira(50_000)],
    ]);
    expect(allocs[2].requestedKobo).toBe(naira(450_000));
    expect(allocs[2].availableBeforeKobo).toBe(naira(300_000));

    const salary = await ensureUserSalaryAccount(db, u.id);
    expect(await getBalance(db, salary)).toBe(naira(250_000)); // remainder stays
    expect(await getBalance(db, await ensureWalletAccount(db, u.id, savings.id))).toBe(
      naira(100_000),
    );
    expect(await getBalance(db, await ensureWalletAccount(db, u.id, car.id))).toBe(0n);

    const [exec] = await db
      .select()
      .from(splitExecutions)
      .where(eq(splitExecutions.id, r.executionId));
    expect(exec.totalToWalletsKobo).toBe(naira(100_000));
    expect(exec.totalToBeneficiariesKobo).toBe(naira(150_000));
    expect(exec.remainingKobo).toBe(naira(250_000));
    expect(provider.transferCount).toBe(2);
    expect(await findUnbalancedTransactions(db)).toEqual([]);
  });

  it("duplicate webhook delivery: one salary payment, one execution", async () => {
    const db = testDb();
    const { u } = await scenario();
    const providerReference = ref("dupwebhook");
    const a = await payIn(u.id, 500_000, providerReference);
    const b = await payIn(u.id, 500_000, providerReference);
    expect(b).toEqual({ salaryPaymentId: a.salaryPaymentId, created: false });

    const provider = new FakePaymentProvider();
    const run = () =>
      runSplit(deps(provider), {
        userId: u.id,
        trigger: "automatic",
        salaryPaymentId: a.salaryPaymentId,
        idempotencyKey: `auto:${randomUUID()}`, // even with different keys
      });
    const [r1, r2] = await Promise.all([run(), run()]);
    expect(r1.executionId).toBe(r2.executionId);
    expect([r1.created, r2.created].sort()).toEqual([false, true]);
    expect(
      await db
        .select()
        .from(salaryPayments)
        .where(eq(salaryPayments.providerReference, providerReference)),
    ).toHaveLength(1);
    expect(
      await db
        .select()
        .from(splitExecutions)
        .where(eq(splitExecutions.salaryPaymentId, a.salaryPaymentId)),
    ).toHaveLength(1);
    expect(provider.transferCount).toBe(2);
  });

  it("5 concurrent Run Now requests produce exactly one allocation set", async () => {
    const db = testDb();
    const { u } = await scenario();
    await payIn(u.id, 500_000);
    const provider = new FakePaymentProvider();

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        runSplit(deps(provider), { userId: u.id, trigger: "manual", idempotencyKey: randomUUID() }),
      ),
    );
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(4);
    for (const f of failed) {
      expect(f.reason).toBeInstanceOf(DomainError);
      expect((f.reason as DomainError).code).toBe("NOTHING_TO_SPLIT");
    }
    const execs = await db.select().from(splitExecutions).where(eq(splitExecutions.userId, u.id));
    expect(execs).toHaveLength(1);
    const allocs = await db
      .select()
      .from(splitAllocations)
      .where(eq(splitAllocations.userId, u.id));
    expect(allocs).toHaveLength(4);
    expect(provider.transferCount).toBe(2);
    expect(await getBalance(db, await ensureUserSalaryAccount(db, u.id))).toBe(naira(250_000));
  });

  it("replaying the same Idempotency-Key returns the original execution", async () => {
    const { u } = await scenario();
    await payIn(u.id, 500_000);
    const key = randomUUID();
    const provider = new FakePaymentProvider();
    const r1 = await runSplit(deps(provider), {
      userId: u.id,
      trigger: "manual",
      idempotencyKey: key,
    });
    const r2 = await runSplit(deps(provider), {
      userId: u.id,
      trigger: "manual",
      idempotencyKey: key,
    });
    expect(r2).toMatchObject({ executionId: r1.executionId, created: false });
    expect(provider.initiateCalls).toHaveLength(2);
  });

  it("Run Now picks the next unsplit salary; a second salary can be split after the first", async () => {
    const { u } = await scenario();
    await payIn(u.id, 500_000);
    const provider = new FakePaymentProvider();
    await runSplit(deps(provider), {
      userId: u.id,
      trigger: "manual",
      idempotencyKey: randomUUID(),
    });
    await expect(
      runSplit(deps(provider), { userId: u.id, trigger: "manual", idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: "NOTHING_TO_SPLIT" });
    await payIn(u.id, 500_000);
    const r = await runSplit(deps(provider), {
      userId: u.id,
      trigger: "manual",
      idempotencyKey: randomUUID(),
    });
    expect(r.created).toBe(true);
  });

  it("unverified users can configure but cannot run a split (backend-enforced)", async () => {
    const db = testDb();
    const u = await createUser(db, { verified: false });
    const w = await createWallet(db, u.id);
    await createRule(db, u.id, { wallet: w, fixedNaira: 10, priority: 1 });
    await payIn(u.id, 1000);
    await expect(
      runSplit(deps(), { userId: u.id, trigger: "manual", idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: "KYC_REQUIRED", httpStatus: 403 });
    expect(
      await db.select().from(splitExecutions).where(eq(splitExecutions.userId, u.id)),
    ).toHaveLength(0);
  });

  it("no salary / no rules / other user's salary payment", async () => {
    const db = testDb();
    const u = await createUser(db);
    const w = await createWallet(db, u.id);
    await expect(
      runSplit(deps(), { userId: u.id, trigger: "manual", idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: "NO_SALARY" });

    await payIn(u.id, 1000);
    await expect(
      runSplit(deps(), { userId: u.id, trigger: "manual", idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: "NO_ACTIVE_RULES" });

    await createRule(db, u.id, { wallet: w, fixedNaira: 10, priority: 1 });
    const other = await createUser(db);
    const { salaryPaymentId } = await payIn(other.id, 1000);
    await expect(
      runSplit(deps(), {
        userId: u.id,
        trigger: "manual",
        salaryPaymentId,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("preview computes the same plan without writing anything", async () => {
    const db = testDb();
    const { u } = await scenario();
    await payIn(u.id, 500_000);
    const plan = await planSplit(db, u.id);
    expect(plan.allocations.map((a) => a.status)).toEqual([
      "success",
      "pending",
      "skipped_insufficient_funds",
      "pending",
    ]);
    expect(plan.remainingKobo).toBe(naira(250_000));
    expect(
      await db.select().from(splitExecutions).where(eq(splitExecutions.userId, u.id)),
    ).toHaveLength(0);
    expect(await db.select().from(transfers).where(eq(transfers.userId, u.id))).toHaveLength(0);
  });

  it("tier limits: a beneficiary rule above the per-transfer cap is skipped as ineligible", async () => {
    const db = testDb();
    const u = await createUser(db);
    const b = await createBeneficiary(db, u.id);
    await createRule(db, u.id, { beneficiary: b, fixedNaira: 1_500_000, priority: 1 });
    await payIn(u.id, 2_000_000);
    const r = await runSplit(deps(), {
      userId: u.id,
      trigger: "manual",
      idempotencyKey: randomUUID(),
    });
    const [alloc] = await db
      .select()
      .from(splitAllocations)
      .where(eq(splitAllocations.executionId, r.executionId));
    expect(alloc.status).toBe("skipped_ineligible");
    expect(alloc.skipReason).toMatch(/per-transfer limit/);
    expect(r.status).toBe("failed");
  });
});
