/**
 * Salary pay-in recording (PLAN.md §6 steps 1–2).
 * One DB transaction: insert salary_payments (unique provider_reference) + ledger `salary_in`.
 * A duplicate delivery of the same provider reference is a no-op that returns the existing row.
 */
import { eq } from "drizzle-orm";
import type { DbOrTx } from "@/server/db";
import { salaryPayments, users, virtualAccounts } from "@/server/db/schema";
import { writeAudit } from "@/server/security/audit";
import { DomainError } from "./errors";
import {
  ensurePlatformAccount,
  ensureUserSalaryAccount,
  postTransaction,
  postings,
} from "./ledger";
import type { Kobo } from "./money";
import { cycleKeyFor } from "./scheduler";

export interface RecordPayinInput {
  userId: string;
  amountKobo: Kobo;
  provider: string;
  providerReference: string;
  receivedAt: Date;
  isTest?: boolean;
  initiatedByAdminId?: string | null;
}

export async function recordSalaryPayment(
  db: DbOrTx,
  input: RecordPayinInput,
): Promise<{ salaryPaymentId: string; created: boolean }> {
  if (input.amountKobo <= 0n) throw new DomainError("VALIDATION", "pay-in amount must be positive");

  const [user] = await db
    .select({ id: users.id, timezone: users.timezone })
    .from(users)
    .where(eq(users.id, input.userId));
  if (!user) throw new DomainError("NOT_FOUND", "user not found");

  const [va] = await db
    .select({ id: virtualAccounts.id })
    .from(virtualAccounts)
    .where(eq(virtualAccounts.userId, input.userId));

  const inserted = await db
    .insert(salaryPayments)
    .values({
      userId: input.userId,
      virtualAccountId: va?.id ?? null,
      amountKobo: input.amountKobo,
      provider: input.provider,
      providerReference: input.providerReference,
      status: "confirmed",
      cycleKey: cycleKeyFor(input.receivedAt, user.timezone),
      isTest: input.isTest ?? false,
      initiatedByAdminId: input.initiatedByAdminId ?? null,
      receivedAt: input.receivedAt,
      confirmedAt: new Date(),
    })
    .onConflictDoNothing({ target: salaryPayments.providerReference })
    .returning({ id: salaryPayments.id });

  if (!inserted.length) {
    const [existing] = await db
      .select({ id: salaryPayments.id, userId: salaryPayments.userId })
      .from(salaryPayments)
      .where(eq(salaryPayments.providerReference, input.providerReference));
    if (existing.userId !== input.userId) {
      throw new DomainError("CONFLICT", "provider reference belongs to another user");
    }
    return { salaryPaymentId: existing.id, created: false };
  }

  const salaryPaymentId = inserted[0].id;
  const providerCash = await ensurePlatformAccount(db, "provider_cash");
  const userSalary = await ensureUserSalaryAccount(db, input.userId);
  await postTransaction(db, {
    reference: `salary_in_${salaryPaymentId}`,
    kind: "salary_in",
    description: input.isTest ? "Salary pay-in (test)" : "Salary pay-in",
    userId: input.userId,
    salaryPaymentId,
    entries: postings.salaryIn(providerCash, userSalary, input.amountKobo),
  });
  await writeAudit(db, {
    actorRole: input.initiatedByAdminId ? "admin" : "system",
    actorUserId: input.initiatedByAdminId ?? null,
    action: "salary.received",
    targetType: "salary_payment",
    targetId: salaryPaymentId,
    metadata: { userId: input.userId, amountKobo: input.amountKobo, isTest: !!input.isTest },
  });
  return { salaryPaymentId, created: true };
}
