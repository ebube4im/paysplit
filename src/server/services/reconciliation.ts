/**
 * Reconciliation (Scope §5): compare our records with the provider's for a time window and record
 * mismatches as issues (one open issue per type + reference). Surfaced in the admin portal and run
 * by the daily cron. Admin test pay-ins and labelled sandbox-simulated transfers are excluded,
 * because they never exist at the provider by design.
 */
import { and, desc, eq, gte, isNull, lt } from "drizzle-orm";
import type { Db } from "@/server/db";
import {
  reconciliationIssues,
  reconciliationRuns,
  salaryPayments,
  transfers,
  virtualAccounts,
} from "@/server/db/schema";
import type { PaymentProvider } from "@/server/ports/PaymentProvider";

type IssueType = "missing_locally" | "missing_at_provider" | "amount_mismatch" | "status_mismatch";

export interface Issue {
  type: IssueType;
  entity: "salary_payment" | "transfer";
  reference: string;
  localValue: Record<string, unknown> | null;
  providerValue: Record<string, unknown> | null;
}

/** Pure comparison, unit-testable. */
export function compareRecords(
  local: {
    payins: { reference: string; amountKobo: bigint }[];
    transfers: {
      reference: string;
      amountKobo: bigint;
      status: string;
      providerTransferCode: string | null;
    }[];
  },
  provider: {
    reference: string;
    kind: "payin" | "transfer";
    amountKobo: bigint;
    status: string;
    customerCode?: string;
  }[],
  knownCustomerCodes: Set<string> = new Set(),
): Issue[] {
  const issues: Issue[] = [];
  const prov = new Map(provider.map((p) => [`${p.kind}:${p.reference}`, p]));
  const localPayins = new Map(local.payins.map((p) => [p.reference, p]));
  const localTransfers = new Map(local.transfers.map((t) => [t.reference, t]));

  for (const p of local.payins) {
    const q = prov.get(`payin:${p.reference}`);
    if (!q)
      issues.push({
        type: "missing_at_provider",
        entity: "salary_payment",
        reference: p.reference,
        localValue: { amountKobo: p.amountKobo.toString() },
        providerValue: null,
      });
    else if (q.amountKobo !== p.amountKobo)
      issues.push({
        type: "amount_mismatch",
        entity: "salary_payment",
        reference: p.reference,
        localValue: { amountKobo: p.amountKobo.toString() },
        providerValue: { amountKobo: q.amountKobo.toString() },
      });
  }
  for (const t of local.transfers) {
    if (t.providerTransferCode?.startsWith("TRF_SIM_")) continue; // labelled sandbox simulation
    const q = prov.get(`transfer:${t.reference}`);
    const localStatus = t.status === "unknown" || t.status === "retrying" ? "pending" : t.status;
    if (!q) {
      if (localStatus !== "failed")
        issues.push({
          type: "missing_at_provider",
          entity: "transfer",
          reference: t.reference,
          localValue: { status: t.status },
          providerValue: null,
        });
    } else if (q.amountKobo !== t.amountKobo) {
      issues.push({
        type: "amount_mismatch",
        entity: "transfer",
        reference: t.reference,
        localValue: { amountKobo: t.amountKobo.toString() },
        providerValue: { amountKobo: q.amountKobo.toString() },
      });
    } else if (q.status !== localStatus) {
      issues.push({
        type: "status_mismatch",
        entity: "transfer",
        reference: t.reference,
        localValue: { status: t.status },
        providerValue: { status: q.status },
      });
    }
  }
  for (const q of provider) {
    if (
      q.kind === "transfer" &&
      q.reference.startsWith("psx_") &&
      !localTransfers.has(q.reference)
    ) {
      issues.push({
        type: "missing_locally",
        entity: "transfer",
        reference: q.reference,
        localValue: null,
        providerValue: { amountKobo: q.amountKobo.toString(), status: q.status },
      });
    }
    if (
      q.kind === "payin" &&
      q.status === "success" &&
      !localPayins.has(q.reference) &&
      q.customerCode &&
      knownCustomerCodes.has(q.customerCode)
    ) {
      issues.push({
        type: "missing_locally",
        entity: "salary_payment",
        reference: q.reference,
        localValue: null,
        providerValue: { amountKobo: q.amountKobo.toString() },
      });
    }
  }
  return issues;
}

export async function runReconciliation(
  deps: { db: Db; provider: PaymentProvider },
  window: { from: Date; to: Date },
  triggeredBy: string,
) {
  const { db } = deps;
  const [run] = await db
    .insert(reconciliationRuns)
    .values({ windowStart: window.from, windowEnd: window.to, triggeredBy })
    .returning();
  try {
    const [payins, trs, providerTxns] = await Promise.all([
      db
        .select({
          reference: salaryPayments.providerReference,
          amountKobo: salaryPayments.amountKobo,
        })
        .from(salaryPayments)
        .where(
          and(
            eq(salaryPayments.isTest, false),
            gte(salaryPayments.receivedAt, window.from),
            lt(salaryPayments.receivedAt, window.to),
          ),
        ),
      db
        .select({
          reference: transfers.reference,
          amountKobo: transfers.amountKobo,
          status: transfers.status,
          providerTransferCode: transfers.providerTransferCode,
        })
        .from(transfers)
        .where(and(gte(transfers.createdAt, window.from), lt(transfers.createdAt, window.to))),
      deps.provider.listTransactions(window),
    ]);
    const customers = await db
      .select({ code: virtualAccounts.providerCustomerCode })
      .from(virtualAccounts);
    const known = new Set(customers.map((c) => c.code).filter((c): c is string => !!c));
    const issues = compareRecords({ payins, transfers: trs }, providerTxns, known);
    for (const i of issues) {
      await db
        .insert(reconciliationIssues)
        .values({ runId: run.id, ...i })
        .onConflictDoNothing();
    }
    await db
      .update(reconciliationRuns)
      .set({
        checkedCount: payins.length + trs.length,
        issueCount: issues.length,
        status: "completed",
        finishedAt: new Date(),
      })
      .where(eq(reconciliationRuns.id, run.id));
    return { runId: run.id, checked: payins.length + trs.length, issues: issues.length };
  } catch (e) {
    await db
      .update(reconciliationRuns)
      .set({ status: "failed", finishedAt: new Date() })
      .where(eq(reconciliationRuns.id, run.id));
    throw e;
  }
}

export async function reconciliationOverview(db: Db) {
  const [runs, issues] = await Promise.all([
    db.select().from(reconciliationRuns).orderBy(desc(reconciliationRuns.startedAt)).limit(10),
    db
      .select()
      .from(reconciliationIssues)
      .where(isNull(reconciliationIssues.resolvedAt))
      .orderBy(desc(reconciliationIssues.createdAt))
      .limit(100),
  ]);
  return { runs, issues };
}

export async function resolveIssue(db: Db, id: string) {
  await db
    .update(reconciliationIssues)
    .set({ resolvedAt: new Date() })
    .where(eq(reconciliationIssues.id, id));
}
