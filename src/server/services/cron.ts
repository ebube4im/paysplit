/**
 * Daily scheduler job (PLAN.md §6). The real split trigger is the pay-in webhook; this is the
 * safety net. Every step is idempotent, so re-running the job (or overlapping runs) is safe.
 *  1. Missed runs: confirmed salary payments of eligible users with no split yet
 *     (e.g. salary arrived before KYC approval, or a crash) -> run them (unique index = no dupes).
 *  2. Pending/unknown transfers older than 5 min -> verify-before-retry via dispatchTransfer.
 *  3. "Upcoming split" reminder 2 days before the expected salary date (dedupe per cycle).
 *  4. "Salary awaited" notice when the expected date has passed with no salary this cycle.
 * The expected salary date never triggers a split.
 */
import { and, eq, isNotNull, isNull, notExists, sql } from "drizzle-orm";
import { formatInTimeZone } from "date-fns-tz";
import { DomainError } from "@/server/core/errors";
import { findTransfersToRetry, runSplit } from "@/server/core/executions";
import { notify } from "@/server/core/notifications";
import { cycleKeyFor, expectedDateInCycle } from "@/server/core/scheduler";
import { dispatchTransfer } from "@/server/core/transfers";
import type { Db } from "@/server/db";
import { salaryPayments, splitExecutions, users } from "@/server/db/schema";
import { logger } from "@/server/logger";
import type { EmailProvider } from "@/server/ports/EmailProvider";
import type { PaymentProvider } from "@/server/ports/PaymentProvider";
import { notifySplitResult } from "@/server/services/payments-webhook";
import { runReconciliation } from "@/server/services/reconciliation";

export interface CronDeps {
  db: Db;
  provider: PaymentProvider;
  email: EmailProvider | null;
  appUrl: string;
  now?: Date;
}

export async function runDailyJob(deps: CronDeps) {
  const now = deps.now ?? new Date();
  const report = { missedRuns: 0, transfersChecked: 0, reminders: 0, awaited: 0, errors: 0 };

  // 1. Missed runs
  const missed = await deps.db
    .select({ id: salaryPayments.id, userId: salaryPayments.userId })
    .from(salaryPayments)
    .innerJoin(users, eq(users.id, salaryPayments.userId))
    .where(
      and(
        eq(salaryPayments.status, "confirmed"),
        eq(users.kycStatus, "approved"),
        isNull(users.closedAt),
        notExists(
          deps.db
            .select({ one: sql`1` })
            .from(splitExecutions)
            .where(eq(splitExecutions.salaryPaymentId, salaryPayments.id)),
        ),
      ),
    )
    .limit(200);
  for (const m of missed) {
    try {
      const r = await runSplit(
        { db: deps.db, provider: deps.provider },
        {
          userId: m.userId,
          trigger: "automatic",
          salaryPaymentId: m.id,
          idempotencyKey: `auto:${m.id}`,
          actor: { userId: null, role: "system" },
        },
      );
      if (r.created) {
        report.missedRuns++;
        await notifySplitResult(deps, m.userId, r.executionId);
      }
    } catch (e) {
      if (!(e instanceof DomainError && ["NO_ACTIVE_RULES", "NOTHING_TO_SPLIT"].includes(e.code))) {
        report.errors++;
        logger.error({ err: (e as Error).message }, "cron: missed run failed");
      }
    }
  }

  // 2. Transfer reconciliation (verify before retry)
  for (const t of await findTransfersToRetry(deps.db, now)) {
    report.transfersChecked++;
    try {
      await dispatchTransfer({ db: deps.db, provider: deps.provider }, t.id);
    } catch (e) {
      report.errors++;
      logger.error({ err: (e as Error).message }, "cron: transfer check failed");
    }
  }

  // 3 + 4. Reminders based on the expected salary day
  const withDay = await deps.db
    .select()
    .from(users)
    .where(and(isNotNull(users.expectedSalaryDay), isNull(users.closedAt)));
  for (const u of withDay) {
    const cycle = cycleKeyFor(now, u.timezone);
    const expected = expectedDateInCycle(cycle, u.expectedSalaryDay!, u.timezone);
    const today = formatInTimeZone(now, u.timezone, "yyyy-MM-dd");
    const expectedDay = formatInTimeZone(expected, u.timezone, "yyyy-MM-dd");
    const inTwoDays = formatInTimeZone(
      new Date(now.getTime() + 2 * 86_400_000),
      u.timezone,
      "yyyy-MM-dd",
    );
    if (inTwoDays === expectedDay) {
      const r = await notify(deps.db, deps.email, {
        userId: u.id,
        type: "split.upcoming",
        title: "Salary split coming up",
        body: `Your salary is expected on ${expected.toLocaleDateString("en-NG", { dateStyle: "medium", timeZone: u.timezone })}. Review your rules before it arrives.`,
        link: "/split-rules",
        dedupeKey: `upcoming:${u.id}:${cycle}`,
      });
      if (r.created) report.reminders++;
    }
    if (today > expectedDay) {
      const [got] = await deps.db
        .select({ id: salaryPayments.id })
        .from(salaryPayments)
        .where(and(eq(salaryPayments.userId, u.id), eq(salaryPayments.cycleKey, cycle)))
        .limit(1);
      if (!got) {
        const r = await notify(deps.db, deps.email, {
          userId: u.id,
          type: "salary.awaited",
          title: "Salary not received yet",
          body: "Your expected salary date has passed and we haven't received a payment. Nothing will be split until it arrives.",
          link: "/dashboard",
          dedupeKey: `awaited:${u.id}:${cycle}`,
        });
        if (r.created) report.awaited++;
      }
    }
  }
  // 5. Reconciliation of the last 48h against the provider
  try {
    const r = await runReconciliation(
      { db: deps.db, provider: deps.provider },
      { from: new Date(now.getTime() - 2 * 86_400_000), to: now },
      "cron",
    );
    Object.assign(report, { reconciliationIssues: r.issues });
  } catch (e) {
    report.errors++;
    logger.error({ err: (e as Error).message }, "cron: reconciliation failed");
  }
  logger.info(report, "cron: daily job finished");
  return report;
}
