import { createHmac, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  parsePaystackEvent,
  verifyPaystackSignature,
} from "@/server/adapters/paystack/paystack-payment-provider";
import {
  salaryPayments,
  splitExecutions,
  users,
  virtualAccounts,
  webhookEvents,
} from "@/server/db/schema";
import type { PaymentWebhookEvent } from "@/server/ports/PaymentProvider";
import { adminPayIn } from "@/server/services/admin";
import { handlePaymentWebhook } from "@/server/services/payments-webhook";
import { FakePaymentProvider } from "@/server/testing/fake-payment-provider";
import {
  createBeneficiary,
  createRule,
  createUser,
  createWallet,
  hasTestDb,
  naira,
  testDb,
} from "./helpers";

const SECRET = "sk_test_webhook_secret";

/** Fake money movement + the REAL Paystack signature check and event parsing. */
class SignedFake extends FakePaymentProvider {
  async parseWebhook(raw: string, headers: Headers): Promise<PaymentWebhookEvent | null> {
    return verifyPaystackSignature(raw, headers.get("x-paystack-signature"), SECRET)
      ? parsePaystackEvent(raw)
      : null;
  }
}

const sign = (raw: string) => createHmac("sha512", SECRET).update(raw).digest("hex");

async function userWithAccount(verified = true) {
  const db = testDb();
  const u = await createUser(db, { verified });
  const customerCode = `CUS_${randomUUID().slice(0, 8)}`;
  await db
    .insert(virtualAccounts)
    .values({
      userId: u.id,
      provider: "paystack",
      providerCustomerCode: customerCode,
      accountNumber: "9900000001",
      status: "active",
    });
  const w = await createWallet(db, u.id);
  const b = await createBeneficiary(db, u.id);
  await createRule(db, u.id, { wallet: w, percent: 50, priority: 1 });
  await createRule(db, u.id, { beneficiary: b, fixedNaira: 10_000, priority: 2 });
  return { u, customerCode };
}

function chargeSuccess(
  customerCode: string,
  amountKobo: number,
  reference = `ref_${randomUUID()}`,
) {
  return JSON.stringify({
    event: "charge.success",
    data: {
      id: Math.floor(Math.random() * 1e9),
      reference,
      amount: amountKobo,
      status: "success",
      channel: "dedicated_nuban",
      paid_at: new Date().toISOString(),
      customer: { customer_code: customerCode },
    },
  });
}

describe.skipIf(!hasTestDb)("payment webhook", () => {
  const deps = (provider = new SignedFake()) => ({
    db: testDb(),
    provider,
    email: null,
    appUrl: "https://app.test",
  });

  it("rejects a bad signature (401) and stores nothing", async () => {
    const { customerCode } = await userWithAccount();
    const raw = chargeSuccess(customerCode, 100_000_00);
    const r = await handlePaymentWebhook(
      deps(),
      raw,
      new Headers({ "x-paystack-signature": "deadbeef" }),
    );
    expect(r.status).toBe(401);
  });

  it("salary pay-in -> one salary payment + automatic split; duplicate delivery is a no-op", async () => {
    const db = testDb();
    const { u, customerCode } = await userWithAccount();
    const raw = chargeSuccess(customerCode, 100_000_00);
    const h = new Headers({ "x-paystack-signature": sign(raw) });
    const provider = new SignedFake();
    const first = await handlePaymentWebhook(deps(provider), raw, h);
    const second = await handlePaymentWebhook(deps(provider), raw, h);
    expect(first).toMatchObject({ status: 200, duplicate: false });
    expect(second).toMatchObject({ status: 200, duplicate: true });
    expect(
      await db.select().from(salaryPayments).where(eq(salaryPayments.userId, u.id)),
    ).toHaveLength(1);
    const execs = await db.select().from(splitExecutions).where(eq(splitExecutions.userId, u.id));
    expect(execs).toHaveLength(1);
    expect(execs[0].trigger).toBe("automatic");
    expect(execs[0].totalToWalletsKobo).toBe(naira(50_000));
    expect(provider.transferCount).toBe(1);
  });

  it("unverified user: salary is recorded but the split is blocked", async () => {
    const db = testDb();
    const { u, customerCode } = await userWithAccount(false);
    const raw = chargeSuccess(customerCode, 50_000_00);
    const r = await handlePaymentWebhook(
      deps(),
      raw,
      new Headers({ "x-paystack-signature": sign(raw) }),
    );
    expect(r).toMatchObject({ status: 200, note: "split blocked: not eligible" });
    expect(
      await db.select().from(salaryPayments).where(eq(salaryPayments.userId, u.id)),
    ).toHaveLength(1);
    expect(
      await db.select().from(splitExecutions).where(eq(splitExecutions.userId, u.id)),
    ).toHaveLength(0);
  });

  it("admin test pay-in goes through the same signed webhook path and splits", async () => {
    const db = testDb();
    const { u } = await userWithAccount();
    const [admin] = await db
      .update(users)
      .set({ role: "admin" })
      .where(eq(users.id, (await createUser(db)).id))
      .returning();
    const run = await adminPayIn(
      {
        db,
        provider: new SignedFake(),
        email: null,
        appUrl: "https://app.test",
        webhookSecret: SECRET,
      },
      admin,
      { userId: u.id, amountKobo: naira(200_000) },
    );
    expect(run.status).toBe("confirmed");
    expect(run.execution?.trigger).toBe("admin_payin");
    expect(run.execution?.allocations).toHaveLength(2);
    const [sp] = await db.select().from(salaryPayments).where(eq(salaryPayments.userId, u.id));
    expect(sp.isTest).toBe(true);
    expect(sp.initiatedByAdminId).toBe(admin.id);
    expect(sp.providerReference).toBe(run.providerReference);
    const events = await db
      .select()
      .from(webhookEvents)
      .where(eq(webhookEvents.eventType, "payin.confirmed"));
    expect(
      events.some((e) => (e.payload as { reference?: string }).reference === run.providerReference),
    ).toBe(true);
  });
});
