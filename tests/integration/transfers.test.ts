import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { runSplit } from "@/server/core/executions";
import {
  ensureUserSalaryAccount,
  findUnbalancedTransactions,
  getBalance,
} from "@/server/core/ledger";
import { recordSalaryPayment } from "@/server/core/payins";
import {
  MAX_TRANSFER_ATTEMPTS,
  applyTransferStatus,
  dispatchTransfer,
} from "@/server/core/transfers";
import {
  ledgerTransactions,
  splitAllocations,
  splitExecutions,
  transferAttempts,
  transfers,
} from "@/server/db/schema";
import {
  type InitiateBehaviour,
  FakePaymentProvider,
} from "@/server/testing/fake-payment-provider";
import {
  PII_KEY,
  createBeneficiary,
  createRule,
  createUser,
  hasTestDb,
  naira,
  ref,
  testDb,
} from "./helpers";

/** One verified user, one ₦100k beneficiary rule, ₦300k salary, run with a scripted provider. */
async function setup(first: InitiateBehaviour) {
  const db = testDb();
  const u = await createUser(db);
  const b = await createBeneficiary(db, u.id);
  await createRule(db, u.id, { beneficiary: b, fixedNaira: 100_000, priority: 1 });
  await recordSalaryPayment(db, {
    userId: u.id,
    amountKobo: naira(300_000),
    provider: "test",
    providerReference: ref("pay"),
    receivedAt: new Date(),
  });
  const provider = new FakePaymentProvider();
  provider.initiateQueue = [first];
  const d = { db, provider, piiKey: PII_KEY };
  const run = await runSplit(d, { userId: u.id, trigger: "manual", idempotencyKey: randomUUID() });
  const [t] = await db.select().from(transfers).where(eq(transfers.userId, u.id));
  const salary = await ensureUserSalaryAccount(db, u.id);
  return { db, u, provider, d, run, t, salary };
}

const reload = async (id: string) =>
  (await testDb().select().from(transfers).where(eq(transfers.id, id)))[0];

describe.skipIf(!hasTestDb)("idempotent transfers", () => {
  it("timeout before send -> unknown -> verify (not found) -> retry with SAME reference -> one success", async () => {
    const { db, provider, d, t, salary, run } = await setup("timeout_before_send");
    expect(t.status).toBe("unknown");
    expect(run.status).toBe("pending"); // shown as pending while unresolved

    provider.initiateQueue = ["success"];
    expect(await dispatchTransfer(d, t.id)).toBe("success");

    expect(provider.verifyCalls).toEqual([t.reference]); // verified BEFORE retrying
    expect(provider.initiateCalls.map((c) => c.reference)).toEqual([t.reference, t.reference]);
    expect(provider.transferCount).toBe(1);
    const after = await reload(t.id);
    expect(after.attempts).toBe(2);
    const attempts = await db
      .select()
      .from(transferAttempts)
      .where(eq(transferAttempts.transferId, t.id));
    expect(attempts.map((a) => a.action)).toEqual(["initiate", "verify", "initiate"]);
    expect(await getBalance(db, salary)).toBe(naira(200_000));
    const [exec] = await db
      .select()
      .from(splitExecutions)
      .where(eq(splitExecutions.id, run.executionId));
    expect(exec.status).toBe("successful");
  });

  it("timeout AFTER send -> verify finds it -> never initiates again", async () => {
    const { provider, d, t } = await setup("timeout_after_send");
    expect(t.status).toBe("unknown");
    expect(await dispatchTransfer(d, t.id)).toBe("pending");
    expect(provider.initiateCalls).toHaveLength(1); // no second send
    provider.setStatus(t.reference, "success");
    expect(await dispatchTransfer(d, t.id)).toBe("success");
    expect(provider.initiateCalls).toHaveLength(1);
    expect(provider.transferCount).toBe(1);
  });

  it("failed transfer -> reversal posting restores the salary balance", async () => {
    const { db, t, salary, run } = await setup("failed");
    const after = await reload(t.id);
    expect(after.status).toBe("failed");
    expect(after.failureReason).toBe("Bank declined");
    expect(await getBalance(db, salary)).toBe(naira(300_000)); // fully restored
    const txns = await db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.transferId, t.id));
    expect(txns.map((x) => x.kind).sort()).toEqual([
      "beneficiary_transfer_initiated",
      "beneficiary_transfer_reversed",
    ]);
    const [alloc] = await db
      .select()
      .from(splitAllocations)
      .where(eq(splitAllocations.id, t.allocationId!));
    expect(alloc.status).toBe("failed");
    const [exec] = await db
      .select()
      .from(splitExecutions)
      .where(eq(splitExecutions.id, run.executionId));
    expect(exec.status).toBe("failed");
    expect(exec.remainingKobo).toBe(naira(300_000));
  });

  it("gives up after MAX attempts when the provider never receives it, then reverses", async () => {
    const { db, provider, d, t, salary } = await setup("timeout_before_send");
    provider.defaultInitiate = "timeout_before_send";
    for (let i = 0; i < MAX_TRANSFER_ATTEMPTS + 1; i++) await dispatchTransfer(d, t.id);
    const after = await reload(t.id);
    expect(after.status).toBe("failed");
    expect(after.attempts).toBe(MAX_TRANSFER_ATTEMPTS);
    expect(provider.transferCount).toBe(0);
    expect(await getBalance(db, salary)).toBe(naira(300_000));
  });

  it("verify unavailable -> stays unknown (never assumes failure)", async () => {
    const { provider, d, t } = await setup("timeout_after_send");
    provider.verifyFailures = 1;
    expect(await dispatchTransfer(d, t.id)).toBe("unknown");
    expect(provider.initiateCalls).toHaveLength(1);
    expect((await reload(t.id)).nextRetryAt).not.toBeNull();
  });

  it("status only moves forward; duplicate and out-of-order events are no-ops", async () => {
    const { db, t } = await setup("pending");
    const a = await applyTransferStatus(db, t.id, "success", { source: "webhook" });
    const dup = await applyTransferStatus(db, t.id, "success", { source: "webhook" });
    const back = await applyTransferStatus(db, t.id, "pending", { source: "webhook" });
    const fail = await applyTransferStatus(db, t.id, "failed", { source: "webhook" });
    expect([a.changed, dup.changed, back.changed, fail.changed]).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect((await reload(t.id)).status).toBe("success");
    const settled = await db
      .select()
      .from(ledgerTransactions)
      .where(
        and(
          eq(ledgerTransactions.transferId, t.id),
          eq(ledgerTransactions.kind, "beneficiary_transfer_settled"),
        ),
      );
    expect(settled).toHaveLength(1);
  });

  it("success -> reversed (bank return) puts the money back in the salary account", async () => {
    const { db, t, salary } = await setup("success");
    expect(await getBalance(db, salary)).toBe(naira(200_000));
    const r = await applyTransferStatus(db, t.id, "reversed", {
      source: "webhook",
      failureReason: "Returned",
    });
    expect(r.changed).toBe(true);
    expect(await getBalance(db, salary)).toBe(naira(300_000));
    expect(await findUnbalancedTransactions(db)).toEqual([]);
  });

  it("recipient is created once per beneficiary and cached", async () => {
    const { db, provider, d, u } = await setup("success");
    await recordSalaryPayment(db, {
      userId: u.id,
      amountKobo: naira(300_000),
      provider: "test",
      providerReference: ref("pay2"),
      receivedAt: new Date(),
    });
    await runSplit(d, { userId: u.id, trigger: "manual", idempotencyKey: randomUUID() });
    expect(provider.recipients).toHaveLength(1);
    expect(provider.recipients[0].accountNumber).toBe("0123456789"); // decrypted only for the provider
  });
});
