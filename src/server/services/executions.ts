import { and, asc, desc, eq } from "drizzle-orm";
import { assertEligible } from "@/server/core/eligibility";
import { DomainError } from "@/server/core/errors";
import { eligibilitySubject, planSplit, runSplit } from "@/server/core/executions";
import { displayTransferStatus } from "@/server/core/transfers";
import type { Db, DbOrTx } from "@/server/db";
import { splitAllocations, splitExecutions, transfers } from "@/server/db/schema";
import type { PaymentProvider } from "@/server/ports/PaymentProvider";
import { enforceRateLimit } from "@/server/security/rate-limit";
import type { UserRow } from "@/server/services/users";

export async function previewSplit(db: DbOrTx, user: UserRow, salaryPaymentId?: string) {
  assertEligible(eligibilitySubject(user), "run_split");
  const plan = await planSplit(db, user.id, { salaryPaymentId });
  return {
    salaryPaymentId: plan.salaryPayment.id,
    salaryAmountKobo: plan.salaryPayment.amountKobo,
    receivedAt: plan.salaryPayment.receivedAt,
    availableKobo: plan.availableKobo,
    totalToWalletsKobo: plan.totalToWalletsKobo,
    totalToBeneficiariesKobo: plan.totalToBeneficiariesKobo,
    remainingKobo: plan.remainingKobo,
    allocations: plan.allocations.map((a) => ({
      ruleId: a.rule.id,
      ruleName: a.rule.name,
      destinationType: a.rule.destinationType,
      destinationName: a.destinationName,
      priority: a.rule.priority,
      method: a.rule.method,
      requestedKobo: a.requestedKobo,
      allocatedKobo: a.allocatedKobo,
      status: a.status === "pending" || a.status === "success" ? "will_allocate" : a.status,
      skipReason: a.skipReason,
    })),
  };
}

export async function runNow(
  deps: { db: Db; provider: PaymentProvider },
  user: UserRow,
  idempotencyKey: string,
  salaryPaymentId?: string,
) {
  await enforceRateLimit("run_now", user.id);
  const r = await runSplit(deps, {
    userId: user.id,
    trigger: "manual",
    idempotencyKey,
    salaryPaymentId,
    actor: { userId: user.id, role: "user" },
  });
  return getExecution(deps.db, user.id, r.executionId);
}

export async function listExecutions(db: DbOrTx, userId: string) {
  return db
    .select()
    .from(splitExecutions)
    .where(eq(splitExecutions.userId, userId))
    .orderBy(desc(splitExecutions.startedAt))
    .limit(100);
}

export async function getExecution(db: DbOrTx, userId: string, id: string) {
  const [e] = await db
    .select()
    .from(splitExecutions)
    .where(and(eq(splitExecutions.id, id), eq(splitExecutions.userId, userId)));
  if (!e) throw new DomainError("NOT_FOUND", "Split run not found");
  const allocations = await db
    .select({ a: splitAllocations, t: transfers })
    .from(splitAllocations)
    .leftJoin(transfers, eq(transfers.allocationId, splitAllocations.id))
    .where(eq(splitAllocations.executionId, id))
    .orderBy(asc(splitAllocations.executionOrder));
  return {
    ...e,
    allocations: allocations.map(({ a, t }) => ({
      ...a,
      transfer: t
        ? {
            id: t.id,
            reference: t.reference,
            status: t.status,
            displayStatus: displayTransferStatus(t.status),
            failureReason: t.failureReason,
            attempts: t.attempts,
          }
        : null,
    })),
  };
}
