/**
 * Idempotent beneficiary transfer lifecycle (PLAN.md §6).
 *
 *  - reference = "psx_" + allocationId, sent to the provider as its idempotency key.
 *  - Timeout / 5xx  -> status "unknown" (shown as Pending). NEVER blind-retry:
 *    the next attempt first calls verifyTransfer(reference); only if the provider says it has no
 *    such transfer do we initiate again — with the SAME reference. Max 3 attempts, exponential
 *    backoff, every call recorded in transfer_attempts.
 *  - Status only moves forward (out-of-order webhooks are ignored):
 *      pending/unknown/retrying -> success | failed | reversed ; success -> reversed.
 *  - Every status change commits atomically with its ledger posting and allocation update:
 *      success  : Dr transfers_in_flight / Cr provider_cash
 *      failed   : Dr transfers_in_flight / Cr user_salary   (funds return to the salary account)
 *      reversed : same as failed if never settled; if it had settled, Dr provider_cash / Cr user_salary
 */
import { eq, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "@/server/db";
import {
  beneficiaries,
  splitAllocations,
  splitExecutions,
  transferAttempts,
  transfers,
} from "@/server/db/schema";
import { logger } from "@/server/logger";
import {
  type PaymentProvider,
  ProviderRejectedError,
  ProviderUnavailableError,
  type TransferResult,
} from "@/server/ports/PaymentProvider";
import { decryptPii } from "@/server/security/crypto";
import { writeAudit } from "@/server/security/audit";
import { DomainError } from "./errors";
import {
  ensurePlatformAccount,
  ensureUserSalaryAccount,
  postTransaction,
  postings,
} from "./ledger";

export type TransferStatus = "pending" | "unknown" | "retrying" | "success" | "failed" | "reversed";
export type ExecutionStatus = "pending" | "successful" | "partially_completed" | "failed";
export type AllocationStatus = (typeof splitAllocations.$inferSelect)["status"];

export const MAX_TRANSFER_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 60_000;

const ALLOWED: Record<TransferStatus, TransferStatus[]> = {
  pending: ["unknown", "retrying", "success", "failed", "reversed"],
  unknown: ["pending", "retrying", "success", "failed", "reversed"],
  retrying: ["pending", "unknown", "success", "failed", "reversed"],
  success: ["reversed"],
  failed: [],
  reversed: [],
};

export function canTransition(from: TransferStatus, to: TransferStatus): boolean {
  return ALLOWED[from].includes(to);
}

export function isTerminal(s: TransferStatus): boolean {
  return s === "failed" || s === "reversed";
}

export function isSettledOrTerminal(s: TransferStatus): boolean {
  return s === "success" || isTerminal(s);
}

/** 1m, 2m, 4m ... */
export function backoffMs(attemptNo: number): number {
  return BASE_BACKOFF_MS * 2 ** Math.max(0, attemptNo - 1);
}

/** Execution status from its allocations (PLAN.md §4.9). */
export function deriveExecutionStatus(statuses: AllocationStatus[]): ExecutionStatus {
  if (statuses.some((s) => s === "pending")) return "pending";
  const ok = statuses.filter((s) => s === "success").length;
  if (ok === 0) return "failed";
  return ok === statuses.length ? "successful" : "partially_completed";
}

/** Shown to users while the outcome is being reconciled. */
export function displayTransferStatus(
  s: TransferStatus,
): "Pending" | "Successful" | "Failed" | "Reversed" {
  if (s === "success") return "Successful";
  if (s === "failed") return "Failed";
  if (s === "reversed") return "Reversed";
  return "Pending";
}

// ---------------------------------------------------------------- execution roll-up

export async function recomputeExecution(db: DbOrTx, executionId: string) {
  const rows = await db
    .select({
      status: splitAllocations.status,
      destinationType: splitAllocations.destinationType,
      allocatedKobo: splitAllocations.allocatedKobo,
    })
    .from(splitAllocations)
    .where(eq(splitAllocations.executionId, executionId));

  const status = deriveExecutionStatus(rows.map((r) => r.status));
  // Money that actually left (or is still leaving) the salary account for this run.
  const counts = (r: (typeof rows)[number]) => r.status === "success" || r.status === "pending";
  const toWallets = rows
    .filter((r) => r.destinationType === "wallet" && counts(r))
    .reduce((s, r) => s + r.allocatedKobo, 0n);
  const toBeneficiaries = rows
    .filter((r) => r.destinationType === "beneficiary" && counts(r))
    .reduce((s, r) => s + r.allocatedKobo, 0n);

  await db
    .update(splitExecutions)
    .set({
      status,
      totalToWalletsKobo: toWallets,
      totalToBeneficiariesKobo: toBeneficiaries,
      remainingKobo: sql`${splitExecutions.availableAtStartKobo} - ${toWallets + toBeneficiaries}`,
      completedAt:
        status === "pending" ? null : sql`coalesce(${splitExecutions.completedAt}, now())`,
    })
    .where(eq(splitExecutions.id, executionId));
  return status;
}

// ---------------------------------------------------------------- status application

export interface ApplyStatusInfo {
  failureReason?: string | null;
  providerTransferCode?: string | null;
  source: "provider_response" | "verify" | "webhook" | "reconciliation" | "retry_exhausted";
}

/**
 * Move a transfer to `to` (if allowed) and post the matching ledger entries, all in one DB
 * transaction. Safe to call repeatedly (idempotent) and with out-of-order events.
 */
export async function applyTransferStatus(
  db: Db,
  transferId: string,
  to: TransferStatus,
  info: ApplyStatusInfo,
): Promise<{ changed: boolean; from: TransferStatus; to: TransferStatus }> {
  return db.transaction(async (tx) => {
    const [t] = await tx.select().from(transfers).where(eq(transfers.id, transferId)).for("update");
    if (!t) throw new DomainError("NOT_FOUND", "transfer not found");
    const from = t.status as TransferStatus;

    if (from === to) {
      if (info.providerTransferCode && !t.providerTransferCode) {
        await tx
          .update(transfers)
          .set({ providerTransferCode: info.providerTransferCode, updatedAt: new Date() })
          .where(eq(transfers.id, t.id));
      }
      return { changed: false, from, to };
    }
    if (!canTransition(from, to)) {
      logger.warn(
        { transferId, from, to, source: info.source },
        "transfer: ignored backwards transition",
      );
      return { changed: false, from, to: from };
    }

    const finalNow = to === "success" || isTerminal(to);
    await tx
      .update(transfers)
      .set({
        status: to,
        failureReason:
          to === "failed" || to === "reversed"
            ? (info.failureReason ?? t.failureReason)
            : t.failureReason,
        providerTransferCode: info.providerTransferCode ?? t.providerTransferCode,
        finalizedAt: finalNow ? new Date() : t.finalizedAt,
        nextRetryAt: finalNow ? null : t.nextRetryAt,
        updatedAt: new Date(),
      })
      .where(eq(transfers.id, t.id));

    const inFlight = await ensurePlatformAccount(tx, "transfers_in_flight");
    const providerCash = await ensurePlatformAccount(tx, "provider_cash");
    const userSalary = await ensureUserSalaryAccount(tx, t.userId);
    const common = { userId: t.userId, transferId: t.id, allocationId: t.allocationId };

    if (to === "success") {
      await postTransaction(tx, {
        ...common,
        reference: `trf_settle_${t.id}`,
        kind: "beneficiary_transfer_settled",
        description: "Beneficiary transfer settled",
        entries: postings.transferSettled(inFlight, providerCash, t.amountKobo),
      });
    } else if ((to === "failed" || to === "reversed") && from !== "success") {
      await postTransaction(tx, {
        ...common,
        reference: `trf_rev_${t.id}`,
        kind: "beneficiary_transfer_reversed",
        description: `Beneficiary transfer ${to}; funds returned to salary account`,
        entries: postings.transferReversed(inFlight, userSalary, t.amountKobo),
      });
    } else if (to === "reversed" && from === "success") {
      await postTransaction(tx, {
        ...common,
        reference: `trf_return_${t.id}`,
        kind: "reversal",
        description: "Settled transfer reversed by bank; funds returned to salary account",
        entries: postings.settledTransferReturned(providerCash, userSalary, t.amountKobo),
      });
    }

    if (t.allocationId) {
      const allocationStatus: AllocationStatus | null =
        to === "success" ? "success" : to === "failed" || to === "reversed" ? "failed" : null;
      if (allocationStatus) {
        const [alloc] = await tx
          .update(splitAllocations)
          .set({
            status: allocationStatus,
            skipReason:
              allocationStatus === "failed" ? (info.failureReason ?? `Transfer ${to}`) : null,
            updatedAt: new Date(),
          })
          .where(eq(splitAllocations.id, t.allocationId))
          .returning({ executionId: splitAllocations.executionId });
        if (alloc) await recomputeExecution(tx, alloc.executionId);
      }
    }

    await writeAudit(tx, {
      actorRole: "system",
      actorUserId: t.userId,
      action: "transfer.status_changed",
      targetType: "transfer",
      targetId: t.id,
      metadata: { from, to, source: info.source, reason: info.failureReason ?? undefined },
    });
    return { changed: true, from, to };
  });
}

// ---------------------------------------------------------------- dispatch (talks to provider)

export interface TransferDeps {
  db: Db;
  provider: PaymentProvider;
  now?: () => Date;
  piiKey?: Buffer;
}

function sanitizeError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.replace(/\b\d{10,}\b/g, "[redacted]").slice(0, 300);
}

async function recordAttempt(
  db: Db,
  transferId: string,
  attemptNo: number,
  action: "initiate" | "verify",
  outcome: { result?: TransferResult; error?: unknown },
) {
  await db.insert(transferAttempts).values({
    transferId,
    attemptNo,
    action,
    responseStatus: outcome.error
      ? outcome.error instanceof ProviderUnavailableError
        ? "unavailable"
        : "rejected"
      : "ok",
    providerStatus: outcome.result?.status ?? null,
    error: outcome.error ? sanitizeError(outcome.error) : null,
  });
}

async function ensureRecipient(deps: TransferDeps, beneficiaryId: string): Promise<string> {
  const [b] = await deps.db.select().from(beneficiaries).where(eq(beneficiaries.id, beneficiaryId));
  if (!b) throw new DomainError("NOT_FOUND", "beneficiary not found");
  if (b.providerRecipientCode) return b.providerRecipientCode;
  const { recipientCode } = await deps.provider.createRecipient({
    name: b.accountName,
    accountNumber: decryptPii(b.accountNumberEncrypted, deps.piiKey),
    bankCode: b.bankCode,
  });
  await deps.db
    .update(beneficiaries)
    .set({ providerRecipientCode: recipientCode, updatedAt: new Date() })
    .where(eq(beneficiaries.id, b.id));
  return recipientCode;
}

async function markUnknown(deps: TransferDeps, transferId: string, attemptNo: number) {
  const now = deps.now?.() ?? new Date();
  await deps.db
    .update(transfers)
    .set({
      status: "unknown",
      nextRetryAt: new Date(now.getTime() + backoffMs(attemptNo)),
      updatedAt: now,
    })
    .where(eq(transfers.id, transferId));
}

async function applyResult(
  deps: TransferDeps,
  transferId: string,
  r: TransferResult,
  source: ApplyStatusInfo["source"],
) {
  if (r.status === "success" || r.status === "failed" || r.status === "reversed") {
    await applyTransferStatus(deps.db, transferId, r.status, {
      source,
      failureReason: r.failureReason,
      providerTransferCode: r.providerTransferCode,
    });
  } else if (r.status === "pending") {
    await applyTransferStatus(deps.db, transferId, "pending", {
      source,
      providerTransferCode: r.providerTransferCode,
    });
  }
}

async function initiate(deps: TransferDeps, t: typeof transfers.$inferSelect): Promise<void> {
  const attemptNo = t.attempts + 1;
  const now = deps.now?.() ?? new Date();
  // Count the attempt BEFORE calling out, so a crash mid-call still counts.
  await deps.db
    .update(transfers)
    .set({
      attempts: attemptNo,
      lastAttemptAt: now,
      status: attemptNo > 1 ? "retrying" : t.status,
      updatedAt: now,
    })
    .where(eq(transfers.id, t.id));

  let recipientCode: string;
  try {
    recipientCode = await ensureRecipient(deps, t.beneficiaryId);
  } catch (e) {
    await recordAttempt(deps.db, t.id, attemptNo, "initiate", { error: e });
    if (e instanceof ProviderRejectedError) {
      await applyTransferStatus(deps.db, t.id, "failed", {
        source: "provider_response",
        failureReason: `Recipient rejected: ${sanitizeError(e)}`,
      });
      return;
    }
    // Nothing was sent: safe to retry later from "unknown" (verify will say not_found).
    await markUnknown(deps, t.id, attemptNo);
    return;
  }

  try {
    const r = await deps.provider.initiateTransfer({
      reference: t.reference,
      amountKobo: t.amountKobo,
      recipientCode,
      reason: "PaySplit salary split",
    });
    await recordAttempt(deps.db, t.id, attemptNo, "initiate", { result: r });
    await applyResult(
      deps,
      t.id,
      r.status === "not_found" ? { ...r, status: "pending" } : r,
      "provider_response",
    );
  } catch (e) {
    await recordAttempt(deps.db, t.id, attemptNo, "initiate", { error: e });
    if (e instanceof ProviderRejectedError) {
      await applyTransferStatus(deps.db, t.id, "failed", {
        source: "provider_response",
        failureReason: sanitizeError(e),
      });
    } else {
      await markUnknown(deps, t.id, attemptNo); // outcome unknown: verify before any retry
    }
  }
}

/**
 * Drive one transfer forward. Safe to call any number of times (from the run, the cron job or
 * an admin action): it never sends a second transfer for the same reference unless the
 * provider confirms the first one does not exist.
 */
export async function dispatchTransfer(
  deps: TransferDeps,
  transferId: string,
): Promise<TransferStatus> {
  const [t] = await deps.db.select().from(transfers).where(eq(transfers.id, transferId));
  if (!t) throw new DomainError("NOT_FOUND", "transfer not found");
  if (isSettledOrTerminal(t.status as TransferStatus)) return t.status as TransferStatus;

  if (t.attempts === 0) {
    await initiate(deps, t);
  } else {
    // We have called the provider before: find out what happened first.
    let verified: TransferResult;
    try {
      verified = await deps.provider.verifyTransfer(t.reference);
      await recordAttempt(deps.db, t.id, t.attempts, "verify", { result: verified });
    } catch (e) {
      await recordAttempt(deps.db, t.id, t.attempts, "verify", { error: e });
      await markUnknown(deps, t.id, t.attempts);
      return "unknown";
    }

    if (verified.status === "not_found") {
      if (t.attempts >= MAX_TRANSFER_ATTEMPTS) {
        await applyTransferStatus(deps.db, t.id, "failed", {
          source: "retry_exhausted",
          failureReason: `Transfer could not be completed after ${t.attempts} attempts`,
        });
      } else {
        await initiate(deps, t); // retry with the SAME reference
      }
    } else {
      await applyResult(deps, t.id, verified, "verify");
    }
  }

  const [after] = await deps.db
    .select({ status: transfers.status })
    .from(transfers)
    .where(eq(transfers.id, transferId));
  return after.status as TransferStatus;
}
