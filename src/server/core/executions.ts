/**
 * Split execution orchestrator (PLAN.md §6). Handles automatic (webhook), manual (Run Now) and
 * admin pay-in triggered runs with the same code path.
 *
 * Guarantees:
 *  - Per-user serialisation with pg_advisory_xact_lock(hashtext('split:' || user_id)).
 *  - A salary payment is split at most once (unique index split_executions_salary_uq), whatever
 *    the trigger -> no double runs per pay-in; concurrent Run Now calls cannot re-split money.
 *  - Idempotency-Key per user: replaying the same request returns the original execution.
 *  - Only funds currently in the user's salary account are split. Money already sent to
 *    beneficiaries has left that account (Dr user_salary / Cr transfers_in_flight), so in-flight
 *    funds are never counted twice.
 *  - Allocation rows, wallet postings, transfer rows and their ledger holds are written in ONE
 *    DB transaction; provider calls happen only after it commits.
 *
 * Run Now base: the most recent confirmed salary payment that has not been split yet.
 */
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, lte, notExists, or, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "@/server/db";
import {
  beneficiaries,
  salaryPayments,
  splitAllocations,
  splitExecutions,
  splitRules,
  transfers,
  users,
  wallets,
} from "@/server/db/schema";
import { logger } from "@/server/logger";
import type { PaymentProvider } from "@/server/ports/PaymentProvider";
import { writeAudit } from "@/server/security/audit";
import { type EligibilitySubject, assertEligible, checkTransferLimits } from "./eligibility";
import { DomainError } from "./errors";
import {
  ensurePlatformAccount,
  ensureUserSalaryAccount,
  ensureWalletAccount,
  getBalance,
  postTransaction,
  postings,
} from "./ledger";
import type { Kobo } from "./money";
import { cycleKeyFor } from "./scheduler";
import { type EngineRule, computeAllocations, requestedAmount, sortRules } from "./split-engine";
import {
  type AllocationStatus,
  type TransferStatus,
  deriveExecutionStatus,
  dispatchTransfer,
} from "./transfers";

export type ExecutionTrigger = "automatic" | "manual" | "admin_payin";

type RuleRow = typeof splitRules.$inferSelect & {
  wallet: typeof wallets.$inferSelect | null;
  beneficiary: typeof beneficiaries.$inferSelect | null;
};

export interface PlannedAllocation {
  rule: RuleRow;
  destinationName: string;
  order: number;
  requestedKobo: Kobo;
  allocatedKobo: Kobo;
  availableBeforeKobo: Kobo;
  status: Extract<
    AllocationStatus,
    | "pending"
    | "success"
    | "skipped_insufficient_funds"
    | "skipped_ineligible"
    | "skipped_zero_amount"
  >;
  skipReason: string | null;
}

export interface SplitPlan {
  salaryPayment: typeof salaryPayments.$inferSelect;
  baseKobo: Kobo;
  availableKobo: Kobo;
  allocations: PlannedAllocation[];
  totalToWalletsKobo: Kobo;
  totalToBeneficiariesKobo: Kobo;
  remainingKobo: Kobo;
}

export function eligibilitySubject(u: typeof users.$inferSelect): EligibilitySubject {
  return {
    emailVerified: !!u.emailVerifiedAt,
    kycStatus: u.kycStatus,
    kycTier: u.kycTier,
    closed: !!u.closedAt,
  };
}

async function loadUser(db: DbOrTx, userId: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u) throw new DomainError("NOT_FOUND", "user not found");
  return u;
}

async function loadActiveRules(db: DbOrTx, userId: string): Promise<RuleRow[]> {
  const rows = await db
    .select({ rule: splitRules, wallet: wallets, beneficiary: beneficiaries })
    .from(splitRules)
    .leftJoin(wallets, eq(wallets.id, splitRules.walletId))
    .leftJoin(beneficiaries, eq(beneficiaries.id, splitRules.beneficiaryId))
    .where(
      and(
        eq(splitRules.userId, userId),
        eq(splitRules.status, "active"),
        isNull(splitRules.deletedAt),
      ),
    );
  return rows.map((r) => ({ ...r.rule, wallet: r.wallet, beneficiary: r.beneficiary }));
}

/** Amount already committed to beneficiaries today (user's local day), for the daily cap. */
async function sentTodayKobo(
  db: DbOrTx,
  userId: string,
  timeZone: string,
  now: Date,
): Promise<Kobo> {
  const rows = await db.execute<{ total: string }>(sql`
    select coalesce(sum(amount_kobo), 0)::text as total from transfers
    where user_id = ${userId}
      and status not in ('failed', 'reversed')
      and created_at >= (date_trunc('day', ${now.toISOString()}::timestamptz at time zone ${timeZone}) at time zone ${timeZone})`);
  return BigInt(rows[0]?.total ?? "0");
}

async function pickSalaryPayment(db: DbOrTx, userId: string, salaryPaymentId?: string) {
  if (salaryPaymentId) {
    const [sp] = await db
      .select()
      .from(salaryPayments)
      .where(
        and(
          eq(salaryPayments.id, salaryPaymentId),
          eq(salaryPayments.userId, userId),
          eq(salaryPayments.status, "confirmed"),
        ),
      );
    if (!sp) throw new DomainError("NOT_FOUND", "salary payment not found");
    return sp;
  }
  const [sp] = await db
    .select()
    .from(salaryPayments)
    .where(
      and(
        eq(salaryPayments.userId, userId),
        eq(salaryPayments.status, "confirmed"),
        notExists(
          db
            .select({ one: sql`1` })
            .from(splitExecutions)
            .where(eq(splitExecutions.salaryPaymentId, salaryPayments.id)),
        ),
      ),
    )
    .orderBy(desc(salaryPayments.receivedAt))
    .limit(1);
  if (sp) return sp;
  const [any] = await db
    .select({ id: salaryPayments.id })
    .from(salaryPayments)
    .where(eq(salaryPayments.userId, userId))
    .limit(1);
  throw any
    ? new DomainError("NOTHING_TO_SPLIT", "Your latest salary has already been split.")
    : new DomainError("NO_SALARY", "No salary has been received yet.");
}

/**
 * Compute what a run WOULD do, with no writes. Used by preview and by runSplit (inside its
 * locked transaction, so the numbers it acts on cannot change underneath it).
 */
export async function planSplit(
  db: DbOrTx,
  userId: string,
  opts: { salaryPaymentId?: string; now?: Date } = {},
): Promise<SplitPlan> {
  const now = opts.now ?? new Date();
  const user = await loadUser(db, userId);
  const salaryPayment = await pickSalaryPayment(db, userId, opts.salaryPaymentId);
  const rules = sortRules(await loadActiveRules(db, userId));
  if (!rules.length) throw new DomainError("NO_ACTIVE_RULES", "You have no active split rules.");

  const salaryAccount = await ensureUserSalaryAccount(db, userId);
  const availableKobo = await getBalance(db, salaryAccount);
  const baseKobo = salaryPayment.amountKobo;

  // Destination checks the pure engine cannot know about (archived destinations, tier limits).
  // Daily-cap accounting is conservative: it assumes earlier beneficiary rules are funded.
  const ineligible = new Map<string, string>();
  let committedToday = await sentTodayKobo(db, userId, user.timezone, now);
  for (const r of rules) {
    if (r.destinationType === "wallet" && (!r.wallet || r.wallet.archivedAt)) {
      ineligible.set(r.id, "Wallet is archived");
    } else if (r.destinationType === "beneficiary") {
      if (!r.beneficiary || r.beneficiary.archivedAt) {
        ineligible.set(r.id, "Beneficiary is archived");
        continue;
      }
      const req = requestedAmount(toEngineRule(r), baseKobo);
      const limit = checkTransferLimits(user.kycTier, req, committedToday);
      if (!limit.ok) ineligible.set(r.id, limit.reason);
      else committedToday += req;
    }
  }

  const engine = computeAllocations({
    baseKobo,
    availableKobo,
    rules: rules.filter((r) => !ineligible.has(r.id)).map(toEngineRule),
  });
  const byRule = new Map(engine.allocations.map((a) => [a.ruleId, a]));

  let order = 0;
  const allocations: PlannedAllocation[] = rules.map((rule) => {
    const destinationName =
      rule.destinationType === "wallet"
        ? (rule.wallet?.name ?? "Wallet")
        : (rule.beneficiary?.name ?? "Beneficiary");
    const a = byRule.get(rule.id);
    if (!a) {
      return {
        rule,
        destinationName,
        order: order++,
        requestedKobo: requestedAmount(toEngineRule(rule), baseKobo),
        allocatedKobo: 0n,
        availableBeforeKobo: 0n,
        status: "skipped_ineligible",
        skipReason: ineligible.get(rule.id) ?? "Not eligible",
      };
    }
    const status =
      a.status === "allocated"
        ? rule.destinationType === "wallet"
          ? "success"
          : "pending"
        : a.status;
    return {
      rule,
      destinationName,
      order: order++,
      requestedKobo: a.requestedKobo,
      allocatedKobo: a.allocatedKobo,
      availableBeforeKobo: a.availableBeforeKobo,
      status,
      skipReason:
        a.status === "skipped_insufficient_funds"
          ? "Insufficient funds"
          : a.status === "skipped_zero_amount"
            ? "Amount rounds to ₦0.00"
            : null,
    };
  });

  const sumWhere = (type: "wallet" | "beneficiary") =>
    allocations
      .filter((a) => a.rule.destinationType === type)
      .reduce((s, a) => s + a.allocatedKobo, 0n);
  return {
    salaryPayment,
    baseKobo,
    availableKobo,
    allocations,
    totalToWalletsKobo: sumWhere("wallet"),
    totalToBeneficiariesKobo: sumWhere("beneficiary"),
    remainingKobo: engine.remainingKobo,
  };
}

export function toEngineRule(r: typeof splitRules.$inferSelect): EngineRule {
  return {
    id: r.id,
    priority: r.priority,
    createdAt: r.createdAt,
    method: r.method,
    amountKobo: r.amountKobo,
    percentBps: r.percentBps,
  };
}

// ---------------------------------------------------------------- run

export interface RunSplitInput {
  userId: string;
  trigger: ExecutionTrigger;
  idempotencyKey: string;
  salaryPaymentId?: string;
  actor?: { userId: string | null; role: "user" | "admin" | "system" };
}

export interface RunSplitResult {
  executionId: string;
  created: boolean;
  status: typeof splitExecutions.$inferSelect.status;
  transferIds: string[];
}

export interface ExecutionDeps {
  db: Db;
  provider: PaymentProvider;
  now?: () => Date;
  piiKey?: Buffer;
}

export async function runSplit(deps: ExecutionDeps, input: RunSplitInput): Promise<RunSplitResult> {
  const now = deps.now?.() ?? new Date();
  if (!input.idempotencyKey || input.idempotencyKey.length > 200) {
    throw new DomainError("VALIDATION", "a valid idempotency key is required");
  }

  const result = await deps.db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`split:${input.userId}`}))`);

    const [replay] = await tx
      .select({ id: splitExecutions.id, status: splitExecutions.status })
      .from(splitExecutions)
      .where(
        and(
          eq(splitExecutions.userId, input.userId),
          eq(splitExecutions.idempotencyKey, input.idempotencyKey),
        ),
      );
    if (replay)
      return { executionId: replay.id, created: false, status: replay.status, transferIds: [] };

    if (input.salaryPaymentId) {
      const [already] = await tx
        .select({ id: splitExecutions.id, status: splitExecutions.status })
        .from(splitExecutions)
        .where(eq(splitExecutions.salaryPaymentId, input.salaryPaymentId));
      if (already)
        return { executionId: already.id, created: false, status: already.status, transferIds: [] };
    }

    const user = await loadUser(tx, input.userId);
    assertEligible(eligibilitySubject(user), "run_split");

    const plan = await planSplit(tx, input.userId, { salaryPaymentId: input.salaryPaymentId, now });
    if (plan.availableKobo === 0n) {
      throw new DomainError(
        "NOTHING_TO_SPLIT",
        "There are no funds in your salary account to split.",
      );
    }

    const [execution] = await tx
      .insert(splitExecutions)
      .values({
        userId: input.userId,
        trigger: input.trigger,
        salaryPaymentId: plan.salaryPayment.id,
        cycleKey: plan.salaryPayment.cycleKey ?? cycleKeyFor(now, user.timezone),
        baseAmountKobo: plan.baseKobo,
        availableAtStartKobo: plan.availableKobo,
        totalToWalletsKobo: plan.totalToWalletsKobo,
        totalToBeneficiariesKobo: plan.totalToBeneficiariesKobo,
        remainingKobo: plan.remainingKobo,
        status: deriveExecutionStatus(plan.allocations.map((a) => a.status)),
        reference: `spx_${randomUUID().replace(/-/g, "")}`,
        idempotencyKey: input.idempotencyKey,
        startedAt: now,
      })
      .returning();

    const salaryAccount = await ensureUserSalaryAccount(tx, input.userId);
    const inFlight = await ensurePlatformAccount(tx, "transfers_in_flight");
    const transferIds: string[] = [];

    for (const a of plan.allocations) {
      const r = a.rule;
      const [alloc] = await tx
        .insert(splitAllocations)
        .values({
          executionId: execution.id,
          userId: input.userId,
          ruleId: r.id,
          ruleName: r.name,
          destinationType: r.destinationType,
          walletId: r.walletId,
          beneficiaryId: r.beneficiaryId,
          destinationName: a.destinationName,
          method: r.method,
          amountKobo: r.amountKobo,
          percentBps: r.percentBps,
          priority: r.priority,
          executionOrder: a.order,
          requestedKobo: a.requestedKobo,
          allocatedKobo: a.allocatedKobo,
          availableBeforeKobo: a.availableBeforeKobo,
          status: a.status,
          skipReason: a.skipReason,
        })
        .returning({ id: splitAllocations.id });

      if (a.allocatedKobo === 0n) continue;

      if (r.destinationType === "wallet") {
        const walletAccount = await ensureWalletAccount(tx, input.userId, r.walletId!);
        await postTransaction(tx, {
          reference: `alloc_${alloc.id}`,
          kind: "wallet_allocation",
          description: `Split to wallet "${a.destinationName}"`,
          userId: input.userId,
          executionId: execution.id,
          allocationId: alloc.id,
          salaryPaymentId: plan.salaryPayment.id,
          entries: postings.walletAllocation(salaryAccount, walletAccount, a.allocatedKobo),
        });
      } else {
        const [transfer] = await tx
          .insert(transfers)
          .values({
            userId: input.userId,
            beneficiaryId: r.beneficiaryId!,
            allocationId: alloc.id,
            amountKobo: a.allocatedKobo,
            reference: `psx_${alloc.id.replace(/-/g, "")}`,
            status: "pending",
          })
          .returning({ id: transfers.id });
        await postTransaction(tx, {
          reference: `trf_init_${transfer.id}`,
          kind: "beneficiary_transfer_initiated",
          description: `Transfer to "${a.destinationName}" initiated`,
          userId: input.userId,
          executionId: execution.id,
          allocationId: alloc.id,
          transferId: transfer.id,
          salaryPaymentId: plan.salaryPayment.id,
          entries: postings.transferInitiated(salaryAccount, inFlight, a.allocatedKobo),
        });
        transferIds.push(transfer.id);
      }
    }

    await writeAudit(tx, {
      actorUserId: input.actor?.userId ?? input.userId,
      actorRole: input.actor?.role ?? (input.trigger === "manual" ? "user" : "system"),
      action: "split.run",
      targetType: "split_execution",
      targetId: execution.id,
      metadata: {
        trigger: input.trigger,
        salaryPaymentId: plan.salaryPayment.id,
        availableKobo: plan.availableKobo,
        allocated: plan.totalToWalletsKobo + plan.totalToBeneficiariesKobo,
        rules: plan.allocations.length,
      },
    });

    return { executionId: execution.id, created: true, status: execution.status, transferIds };
  });

  if (!result.created) return result;

  // Provider calls happen only after the money movement is durably recorded.
  for (const id of result.transferIds) {
    try {
      await dispatchTransfer(deps, id);
    } catch (e) {
      // The transfer stays pending/unknown and is picked up by reconciliation (cron).
      logger.error(
        { transferId: id, err: (e as Error).message },
        "split: transfer dispatch failed",
      );
    }
  }
  const [after] = await deps.db
    .select({ status: splitExecutions.status })
    .from(splitExecutions)
    .where(eq(splitExecutions.id, result.executionId));
  return { ...result, status: after.status };
}

/** Transfers that need another push (cron/reconciliation). */
export async function findTransfersToRetry(db: DbOrTx, now: Date, olderThanMs = 5 * 60_000) {
  return db
    .select({ id: transfers.id, status: transfers.status })
    .from(transfers)
    .where(
      and(
        inArray(transfers.status, ["pending", "unknown", "retrying"] satisfies TransferStatus[]),
        lte(transfers.createdAt, new Date(now.getTime() - olderThanMs)),
        or(isNull(transfers.nextRetryAt), lte(transfers.nextRetryAt, now)),
      ),
    );
}
