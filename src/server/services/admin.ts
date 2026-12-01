/**
 * Admin portal services (FR-29..FR-33).
 *
 * Test salary pay-in (FR-32): Paystack test mode has no API to fund a dedicated virtual account,
 * so the admin flow builds the exact `charge.success` (channel `dedicated_nuban`) payload Paystack
 * would send, signs it server-side with the test secret (HMAC-SHA512, same as Paystack), and runs
 * it through the SAME webhook handler: same signature check, same dedupe, same split path.
 * Records are flagged is_test and attributed to the admin.
 */
import { createHmac, randomUUID } from "node:crypto";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { checkEligibility } from "@/server/core/eligibility";
import { DomainError } from "@/server/core/errors";
import { eligibilitySubject } from "@/server/core/executions";
import type { Db } from "@/server/db";
import {
  adminPayinRuns,
  auditLogs,
  salaryPayments,
  splitExecutions,
  splitRules,
  users,
  virtualAccounts,
} from "@/server/db/schema";
import type { EmailProvider } from "@/server/ports/EmailProvider";
import type { PaymentProvider } from "@/server/ports/PaymentProvider";
import { writeAudit } from "@/server/security/audit";
import { getExecution } from "@/server/services/executions";
import { handlePaymentWebhook } from "@/server/services/payments-webhook";
import type { UserRow } from "@/server/services/users";

export async function adminOverview(db: Db) {
  const [[u], [v], [s], [r]] = await Promise.all([
    db.select({ n: count() }).from(users).where(eq(users.role, "user")),
    db
      .select({ n: count() })
      .from(users)
      .where(and(eq(users.role, "user"), eq(users.kycStatus, "approved"))),
    db
      .select({
        total: sql<string>`coalesce(sum(${salaryPayments.amountKobo}), 0)::text`,
        n: count(),
      })
      .from(salaryPayments)
      .where(eq(salaryPayments.status, "confirmed")),
    db.select({ n: count() }).from(adminPayinRuns),
  ]);
  return {
    totalUsers: u.n,
    verifiedUsers: v.n,
    unverifiedUsers: u.n - v.n,
    totalConfirmedSalaryKobo: BigInt(s.total),
    salaryPayments: s.n,
    testPayins: r.n,
  };
}

/** Why a user can or cannot receive a test pay-in. */
async function payinEligibility(db: Db, u: UserRow) {
  const e = checkEligibility(eligibilitySubject(u), "run_split");
  if (!e.ok) return { eligible: false, reason: e.reason };
  const [va] = await db.select().from(virtualAccounts).where(eq(virtualAccounts.userId, u.id));
  if (va?.status !== "active" || !va.providerCustomerCode) {
    return { eligible: false, reason: "Salary account not provisioned yet" };
  }
  const [rules] = await db
    .select({ n: count() })
    .from(splitRules)
    .where(
      and(
        eq(splitRules.userId, u.id),
        eq(splitRules.status, "active"),
        sql`${splitRules.deletedAt} is null`,
      ),
    );
  return {
    eligible: true,
    reason: rules.n ? null : "No active rules: funds will stay in the salary account",
    va,
  };
}

export async function adminListUsers(db: Db, q?: string) {
  const rows = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.role, "user"),
        q
          ? sql`(${users.email} ilike ${`%${q}%`} or ${users.firstName} ilike ${`%${q}%`} or ${users.lastName} ilike ${`%${q}%`})`
          : undefined,
      ),
    )
    .orderBy(desc(users.createdAt))
    .limit(200);
  return Promise.all(
    rows.map(async (u) => {
      const e = await payinEligibility(db, u);
      return {
        id: u.id,
        name: `${u.firstName} ${u.lastName}`.trim(),
        email: u.email,
        kycStatus: u.kycStatus,
        createdAt: u.createdAt,
        eligibleForPayin: e.eligible,
        eligibilityNote: e.reason,
        salaryAccount:
          "va" in e && e.va ? { accountNumber: e.va.accountNumber, bankName: e.va.bankName } : null,
      };
    }),
  );
}

export async function adminPayIn(
  deps: {
    db: Db;
    provider: PaymentProvider;
    email: EmailProvider | null;
    appUrl: string;
    webhookSecret: string;
  },
  admin: UserRow,
  input: { userId: string; amountKobo: bigint },
) {
  const { db } = deps;
  const [u] = await db.select().from(users).where(eq(users.id, input.userId));
  if (!u || u.role !== "user") throw new DomainError("NOT_FOUND", "User not found");
  const e = await payinEligibility(db, u);
  if (!e.eligible || !("va" in e) || !e.va)
    throw new DomainError("CONFLICT", `User not eligible: ${e.reason}`);

  const reference = `admin_payin_${randomUUID().replace(/-/g, "")}`;
  const [run] = await db
    .insert(adminPayinRuns)
    .values({
      adminId: admin.id,
      userId: u.id,
      amountKobo: input.amountKobo,
      providerReference: reference,
      status: "submitted",
    })
    .returning();

  const payload = {
    event: "charge.success",
    data: {
      id: Date.now(),
      reference,
      amount: Number(input.amountKobo),
      currency: "NGN",
      status: "success",
      channel: "dedicated_nuban",
      paid_at: new Date().toISOString(),
      customer: { customer_code: e.va.providerCustomerCode },
      authorization: { channel: "dedicated_nuban" },
      metadata: { source: "paysplit_admin_test_payin" },
    },
  };
  const raw = JSON.stringify(payload);
  const signature = createHmac("sha512", deps.webhookSecret).update(raw).digest("hex");

  try {
    const outcome = await handlePaymentWebhook(
      {
        db,
        provider: deps.provider,
        email: deps.email,
        appUrl: deps.appUrl,
        initiatedByAdminId: admin.id,
      },
      raw,
      new Headers({ "x-paystack-signature": signature, "content-type": "application/json" }),
    );
    if (outcome.status !== 200) throw new Error("signature rejected");
    await db
      .update(adminPayinRuns)
      .set({
        status: "confirmed",
        salaryPaymentId: outcome.salaryPaymentId ?? null,
        executionId: outcome.executionId ?? null,
        error: outcome.note ?? null,
        completedAt: new Date(),
      })
      .where(eq(adminPayinRuns.id, run.id));
  } catch (err) {
    await db
      .update(adminPayinRuns)
      .set({
        status: "failed",
        error: (err as Error).message.slice(0, 300),
        completedAt: new Date(),
      })
      .where(eq(adminPayinRuns.id, run.id));
    throw err;
  } finally {
    await writeAudit(db, {
      actorUserId: admin.id,
      actorRole: "admin",
      action: "admin.payin",
      targetType: "user",
      targetId: u.id,
      metadata: { runId: run.id, amountKobo: input.amountKobo, reference },
    });
  }
  return adminPayinDetail(db, run.id);
}

export async function adminPayinDetail(db: Db, id: string) {
  const [run] = await db.select().from(adminPayinRuns).where(eq(adminPayinRuns.id, id));
  if (!run) throw new DomainError("NOT_FOUND", "Run not found");
  const execution = run.executionId ? await getExecution(db, run.userId, run.executionId) : null;
  const [u] = await db
    .select({ email: users.email, firstName: users.firstName, lastName: users.lastName })
    .from(users)
    .where(eq(users.id, run.userId));
  return { ...run, user: u, execution };
}

export async function adminListPayins(db: Db) {
  return db
    .select({ run: adminPayinRuns, email: users.email, executionStatus: splitExecutions.status })
    .from(adminPayinRuns)
    .innerJoin(users, eq(users.id, adminPayinRuns.userId))
    .leftJoin(splitExecutions, eq(splitExecutions.id, adminPayinRuns.executionId))
    .orderBy(desc(adminPayinRuns.createdAt))
    .limit(100);
}

export async function adminSalaryTransactions(db: Db) {
  return db
    .select({ p: salaryPayments, email: users.email })
    .from(salaryPayments)
    .innerJoin(users, eq(users.id, salaryPayments.userId))
    .orderBy(desc(salaryPayments.receivedAt))
    .limit(200);
}

export async function adminAuditLogs(db: Db) {
  return db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(200);
}
