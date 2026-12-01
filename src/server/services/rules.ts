/**
 * Split rules (FR-14..FR-17).
 *  - One live rule per destination (DB partial unique index); creating a second returns 409 with
 *    the existing rule id so the UI can redirect to it.
 *  - New rules start as "draft"; activation is explicit (review step), and is blocked when the
 *    active percentage rules would exceed 100%. Fixed amounts are guarded at run time.
 *  - Edits/deletes never change history: executions keep a snapshot of each rule.
 */
import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import { assertEligible } from "@/server/core/eligibility";
import { DomainError } from "@/server/core/errors";
import { eligibilitySubject, toEngineRule } from "@/server/core/executions";
import { bpsToPercentString, formatNaira } from "@/server/core/money";
import { nextExpectedSalaryDate } from "@/server/core/scheduler";
import { projectedRequestKobo, sortRules, totalPercentBps } from "@/server/core/split-engine";
import type { DbOrTx } from "@/server/db";
import {
  beneficiaries,
  salaryPayments,
  splitAllocations,
  splitRules,
  wallets,
} from "@/server/db/schema";
import { writeAudit } from "@/server/security/audit";
import type { UserRow } from "@/server/services/users";
import type { CreateRuleInput, UpdateRuleInput } from "@/shared/schemas/destinations";
import { isUniqueViolation } from "./destinations";

interface Ctx {
  ip?: string | null;
  userAgent?: string | null;
}

type Rule = typeof splitRules.$inferSelect;

export async function listRules(db: DbOrTx, user: UserRow) {
  const rows = await db
    .select({ rule: splitRules, walletName: wallets.name, beneficiaryName: beneficiaries.name })
    .from(splitRules)
    .leftJoin(wallets, eq(wallets.id, splitRules.walletId))
    .leftJoin(beneficiaries, eq(beneficiaries.id, splitRules.beneficiaryId))
    .where(and(eq(splitRules.userId, user.id), isNull(splitRules.deletedAt)))
    .orderBy(asc(splitRules.priority), asc(splitRules.createdAt));
  const sorted = sortRules(
    rows.map((r) => ({ ...r.rule, destinationName: r.walletName ?? r.beneficiaryName ?? "—" })),
  );
  const [lastSalary] = await db
    .select({ amountKobo: salaryPayments.amountKobo })
    .from(salaryPayments)
    .where(and(eq(salaryPayments.userId, user.id), eq(salaryPayments.status, "confirmed")))
    .orderBy(desc(salaryPayments.receivedAt))
    .limit(1);
  const active = sorted.filter((r) => r.status === "active");
  const warnings: string[] = [];
  if (totalPercentBps(active) > 10000)
    warnings.push("Active percentage rules add up to more than 100%.");
  if (lastSalary) {
    const projected = projectedRequestKobo(active.map(toEngineRule), lastSalary.amountKobo);
    if (projected > lastSalary.amountKobo) {
      warnings.push(
        `Your active rules request ${formatNaira(projected)}, more than your last salary of ${formatNaira(lastSalary.amountKobo)}. Lower-priority rules will be skipped.`,
      );
    }
  }
  return {
    rules: sorted.map(describe),
    warnings,
    nextExpectedDate: user.expectedSalaryDay
      ? nextExpectedSalaryDate(new Date(), user.expectedSalaryDay, user.timezone)
      : null,
  };
}

function describe(r: Rule & { destinationName: string }) {
  return {
    ...r,
    valueLabel:
      r.method === "fixed"
        ? formatNaira(r.amountKobo ?? 0n)
        : `${bpsToPercentString(r.percentBps ?? 0)}%`,
  };
}

export async function getRule(db: DbOrTx, userId: string, id: string) {
  const [row] = await db
    .select({ rule: splitRules, walletName: wallets.name, beneficiaryName: beneficiaries.name })
    .from(splitRules)
    .leftJoin(wallets, eq(wallets.id, splitRules.walletId))
    .leftJoin(beneficiaries, eq(beneficiaries.id, splitRules.beneficiaryId))
    .where(and(eq(splitRules.id, id), eq(splitRules.userId, userId), isNull(splitRules.deletedAt)));
  if (!row) throw new DomainError("NOT_FOUND", "Rule not found");
  const history = await db
    .select({
      executionId: splitAllocations.executionId,
      requestedKobo: splitAllocations.requestedKobo,
      allocatedKobo: splitAllocations.allocatedKobo,
      status: splitAllocations.status,
      skipReason: splitAllocations.skipReason,
      createdAt: splitAllocations.createdAt,
    })
    .from(splitAllocations)
    .where(eq(splitAllocations.ruleId, id))
    .orderBy(desc(splitAllocations.createdAt))
    .limit(50);
  return {
    ...describe({ ...row.rule, destinationName: row.walletName ?? row.beneficiaryName ?? "—" }),
    history,
  };
}

async function assertDestination(
  db: DbOrTx,
  userId: string,
  type: "wallet" | "beneficiary",
  id: string,
) {
  const table = type === "wallet" ? wallets : beneficiaries;
  const [d] = await db
    .select({ id: table.id, archivedAt: table.archivedAt })
    .from(table)
    .where(and(eq(table.id, id), eq(table.userId, userId)));
  if (!d || d.archivedAt) {
    throw new DomainError("VALIDATION", "Choose one of your destinations", {
      destinationId: "Not found",
    });
  }
}

async function assertPercentCap(
  db: DbOrTx,
  userId: string,
  candidate: Pick<Rule, "id" | "method" | "percentBps">,
) {
  if (candidate.method !== "percentage") return;
  const active = await db
    .select({ method: splitRules.method, percentBps: splitRules.percentBps })
    .from(splitRules)
    .where(
      and(
        eq(splitRules.userId, userId),
        eq(splitRules.status, "active"),
        isNull(splitRules.deletedAt),
        candidate.id ? ne(splitRules.id, candidate.id) : undefined,
      ),
    );
  const total = totalPercentBps([...active, candidate]);
  if (total > 10000) {
    throw new DomainError(
      "VALIDATION",
      `Active percentage rules would total ${bpsToPercentString(total)}%. Keep them at or below 100%.`,
      { percentBps: "Over 100% in total" },
    );
  }
}

export async function createRule(db: DbOrTx, user: UserRow, input: CreateRuleInput, ctx: Ctx = {}) {
  assertEligible(eligibilitySubject(user), "configure");
  await assertDestination(db, user.id, input.destinationType, input.destinationId);
  const values = {
    userId: user.id,
    name: input.name,
    destinationType: input.destinationType,
    walletId: input.destinationType === "wallet" ? input.destinationId : null,
    beneficiaryId: input.destinationType === "beneficiary" ? input.destinationId : null,
    method: input.method,
    amountKobo: input.method === "fixed" ? BigInt(input.amountKobo!) : null,
    percentBps: input.method === "percentage" ? input.percentBps! : null,
    priority: input.priority,
    status: "draft" as const,
  };
  let rule: Rule;
  try {
    [rule] = await db.insert(splitRules).values(values).returning();
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const col = input.destinationType === "wallet" ? splitRules.walletId : splitRules.beneficiaryId;
    const [existing] = await db
      .select({ id: splitRules.id })
      .from(splitRules)
      .where(and(eq(col, input.destinationId), isNull(splitRules.deletedAt)));
    throw new DomainError(
      "CONFLICT",
      "This destination already has a split rule. Edit that rule instead.",
      {
        existingRuleId: existing?.id ?? "",
      },
    );
  }
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "rule.create",
    targetType: "split_rule",
    targetId: rule.id,
    metadata: { method: rule.method, priority: rule.priority },
    ...ctx,
  });
  if (input.activate) return setRuleStatus(db, user, rule.id, "active", ctx);
  return getRule(db, user.id, rule.id);
}

export async function updateRule(
  db: DbOrTx,
  user: UserRow,
  id: string,
  input: UpdateRuleInput,
  ctx: Ctx = {},
) {
  const current = await getRule(db, user.id, id);
  const method = input.method ?? current.method;
  const next = {
    name: input.name ?? current.name,
    method,
    amountKobo:
      method === "fixed"
        ? input.amountKobo
          ? BigInt(input.amountKobo)
          : current.amountKobo
        : null,
    percentBps: method === "percentage" ? (input.percentBps ?? current.percentBps) : null,
    priority: input.priority ?? current.priority,
  };
  if (method === "fixed" && !next.amountKobo)
    throw new DomainError("VALIDATION", "Enter an amount", { amountKobo: "Required" });
  if (method === "percentage" && !next.percentBps)
    throw new DomainError("VALIDATION", "Enter a percentage", { percentBps: "Required" });
  if (current.status === "active")
    await assertPercentCap(db, user.id, { id, method, percentBps: next.percentBps });
  await db
    .update(splitRules)
    .set({ ...next, updatedAt: new Date() })
    .where(eq(splitRules.id, id));
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "rule.update",
    targetType: "split_rule",
    targetId: id,
    metadata: { fields: Object.keys(input) },
    ...ctx,
  });
  return getRule(db, user.id, id);
}

export async function setRuleStatus(
  db: DbOrTx,
  user: UserRow,
  id: string,
  status: "active" | "paused",
  ctx: Ctx = {},
) {
  const r = await getRule(db, user.id, id);
  if (status === "active")
    await assertPercentCap(db, user.id, { id, method: r.method, percentBps: r.percentBps });
  await db.update(splitRules).set({ status, updatedAt: new Date() }).where(eq(splitRules.id, id));
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: status === "active" ? "rule.activate" : "rule.pause",
    targetType: "split_rule",
    targetId: id,
    ...ctx,
  });
  return getRule(db, user.id, id);
}

export async function deleteRule(db: DbOrTx, user: UserRow, id: string, ctx: Ctx = {}) {
  await getRule(db, user.id, id);
  await db
    .update(splitRules)
    .set({ deletedAt: new Date(), status: "paused", updatedAt: new Date() })
    .where(eq(splitRules.id, id));
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "rule.delete",
    targetType: "split_rule",
    targetId: id,
    ...ctx,
  });
}

export async function reorderRules(
  db: DbOrTx,
  user: UserRow,
  order: { id: string; priority: number }[],
  ctx: Ctx = {},
) {
  for (const o of order) await getRule(db, user.id, o.id); // ownership for every id
  for (const o of order) {
    await db
      .update(splitRules)
      .set({ priority: o.priority, updatedAt: new Date() })
      .where(eq(splitRules.id, o.id));
  }
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "rule.reorder",
    metadata: { count: order.length },
    ...ctx,
  });
  return listRules(db, user);
}
