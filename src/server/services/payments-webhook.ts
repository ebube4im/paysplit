/**
 * Payment webhook processing (PLAN.md §6). Order of operations:
 *  1. Verify the signature over the RAW body (provider.parseWebhook) — invalid -> 401.
 *  2. Insert webhook_events with a unique event_key — a duplicate delivery is a no-op.
 *  3. Apply the event idempotently (salary pay-in, transfer status, virtual account).
 * The admin "test pay-in" builds a signed provider payload and calls THIS function, so it goes
 * through exactly the same verification, dedupe and split path as a real pay-in.
 */
import { eq } from "drizzle-orm";
import { formatNaira } from "@/server/core/money";
import { notify } from "@/server/core/notifications";
import { eligibilitySubject, runSplit } from "@/server/core/executions";
import { checkEligibility } from "@/server/core/eligibility";
import { DomainError } from "@/server/core/errors";
import { recordSalaryPayment } from "@/server/core/payins";
import { applyTransferStatus } from "@/server/core/transfers";
import type { Db } from "@/server/db";
import {
  splitExecutions,
  transfers,
  users,
  virtualAccounts,
  webhookEvents,
} from "@/server/db/schema";
import { renderEmail } from "@/server/email/templates";
import { logger } from "@/server/logger";
import type { EmailProvider } from "@/server/ports/EmailProvider";
import type { PaymentProvider, PaymentWebhookEvent } from "@/server/ports/PaymentProvider";

export interface WebhookDeps {
  db: Db;
  provider: PaymentProvider;
  email: EmailProvider | null;
  appUrl: string;
  /** Set by the admin pay-in flow. */
  initiatedByAdminId?: string | null;
}

export type WebhookOutcome =
  | { status: 401 }
  | {
      status: 200;
      duplicate: boolean;
      event?: PaymentWebhookEvent["type"];
      salaryPaymentId?: string;
      executionId?: string;
      note?: string;
    };

/** Store only non-PII fields of the event. */
function safePayload(e: PaymentWebhookEvent): Record<string, unknown> {
  switch (e.type) {
    case "payin.confirmed":
      return {
        type: e.type,
        reference: e.reference,
        amountKobo: e.amountKobo.toString(),
        channel: e.channel,
      };
    case "transfer.updated":
      return { type: e.type, reference: e.reference, status: e.status };
    case "virtual_account.updated":
      return { type: e.type, status: e.status };
    default:
      return { type: e.type, rawType: e.rawType };
  }
}

export async function handlePaymentWebhook(
  deps: WebhookDeps,
  rawBody: string,
  headers: Headers,
): Promise<WebhookOutcome> {
  const event = await deps.provider.parseWebhook(rawBody, headers);
  if (!event) {
    logger.warn({ provider: deps.provider.name }, "webhook: invalid signature");
    return { status: 401 };
  }

  const inserted = await deps.db
    .insert(webhookEvents)
    .values({
      provider: deps.provider.name,
      eventKey: event.eventKey,
      eventType: event.type,
      payload: safePayload(event),
      signatureValid: true,
    })
    .onConflictDoNothing({ target: webhookEvents.eventKey })
    .returning({ id: webhookEvents.id });
  let eventId: string;
  if (inserted.length) {
    eventId = inserted[0].id;
  } else {
    // Seen before: a no-op if it was fully processed; otherwise (an earlier attempt crashed)
    // process it again — every step below is idempotent.
    const [seen] = await deps.db
      .select({ id: webhookEvents.id, processedAt: webhookEvents.processedAt })
      .from(webhookEvents)
      .where(eq(webhookEvents.eventKey, event.eventKey));
    if (seen.processedAt) return { status: 200, duplicate: true, event: event.type };
    eventId = seen.id;
  }

  try {
    const result = await apply(deps, event);
    await deps.db
      .update(webhookEvents)
      .set({ processedAt: new Date() })
      .where(eq(webhookEvents.id, eventId));
    return { status: 200, duplicate: false, event: event.type, ...result };
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300);
    await deps.db.update(webhookEvents).set({ error: msg }).where(eq(webhookEvents.id, eventId));
    logger.error({ eventType: event.type, err: msg }, "webhook: processing failed");
    throw e;
  }
}

async function apply(deps: WebhookDeps, event: PaymentWebhookEvent) {
  switch (event.type) {
    case "payin.confirmed":
      return applyPayin(deps, event);
    case "transfer.updated": {
      const [t] = await deps.db
        .select()
        .from(transfers)
        .where(eq(transfers.reference, event.reference));
      if (!t) return { note: "unknown transfer reference" };
      const r = await applyTransferStatus(deps.db, t.id, event.status, {
        source: "webhook",
        failureReason: event.failureReason,
        providerTransferCode: event.providerTransferCode,
      });
      if (r.changed && (event.status === "failed" || event.status === "reversed")) {
        await notify(deps.db, deps.email, {
          userId: t.userId,
          type: "transfer.failed",
          title: "A transfer did not go through",
          body: `Your transfer of ${formatNaira(t.amountKobo)} ${event.status === "reversed" ? "was reversed" : "failed"}. The money is back in your salary account.`,
          link: "/transactions",
          dedupeKey: `transfer_failed:${t.id}`,
          email: renderEmail({
            subject: "A PaySplit transfer did not go through",
            heading: "Transfer unsuccessful",
            paragraphs: [
              `Your transfer of ${formatNaira(t.amountKobo)} ${event.status === "reversed" ? "was reversed by the bank" : "failed"}.`,
              "The full amount has been returned to your PaySplit salary account.",
            ],
            cta: { label: "View transactions", url: `${deps.appUrl}/transactions` },
          }),
        });
      }
      if (r.changed && event.status === "success") await notifyReceipt(deps, t.id);
      return {};
    }
    case "virtual_account.updated": {
      await deps.db
        .update(virtualAccounts)
        .set({
          status: event.status,
          ...(event.accountNumber ? { accountNumber: event.accountNumber } : {}),
          ...(event.accountName ? { accountName: event.accountName } : {}),
          ...(event.bankName ? { bankName: event.bankName } : {}),
          updatedAt: new Date(),
        })
        .where(eq(virtualAccounts.providerCustomerCode, event.customerCode));
      return {};
    }
    default:
      return { note: "ignored" };
  }
}

async function notifyReceipt(deps: WebhookDeps, transferId: string) {
  const [t] = await deps.db.select().from(transfers).where(eq(transfers.id, transferId));
  if (!t) return;
  await notify(deps.db, deps.email, {
    userId: t.userId,
    type: "transfer.receipt",
    title: "Transfer successful",
    body: `${formatNaira(t.amountKobo)} was delivered. Reference ${t.reference}.`,
    link: `/transactions?ref=${t.reference}`,
    dedupeKey: `receipt:${t.id}`,
    email: renderEmail({
      subject: `Receipt: ${formatNaira(t.amountKobo)} sent`,
      heading: "Transfer receipt",
      paragraphs: [
        `Amount: ${formatNaira(t.amountKobo)}`,
        `Reference: ${t.reference}`,
        `Date: ${new Date().toUTCString()}`,
      ],
      cta: { label: "Download receipt", url: `${deps.appUrl}/transactions?ref=${t.reference}` },
    }),
  });
}

async function applyPayin(
  deps: WebhookDeps,
  event: Extract<PaymentWebhookEvent, { type: "payin.confirmed" }>,
) {
  if (event.channel !== "dedicated_nuban") return { note: `ignored channel ${event.channel}` };
  const [va] = await deps.db
    .select({ userId: virtualAccounts.userId })
    .from(virtualAccounts)
    .where(eq(virtualAccounts.providerCustomerCode, event.customerCode));
  if (!va) return { note: "unknown customer" };

  const { salaryPaymentId, created } = await deps.db.transaction((tx) =>
    recordSalaryPayment(tx, {
      userId: va.userId,
      amountKobo: event.amountKobo,
      provider: deps.provider.name,
      providerReference: event.reference,
      receivedAt: event.paidAt,
      isTest: !!deps.initiatedByAdminId || event.reference.startsWith("admin_payin_"),
      initiatedByAdminId: deps.initiatedByAdminId ?? null,
    }),
  );
  if (!created) return { salaryPaymentId, note: "duplicate pay-in" };

  const [user] = await deps.db.select().from(users).where(eq(users.id, va.userId));
  await notify(deps.db, deps.email, {
    userId: user.id,
    type: "salary.received",
    title: "Salary received",
    body: `${formatNaira(event.amountKobo)} arrived in your salary account.`,
    link: "/dashboard",
    dedupeKey: `salary_received:${salaryPaymentId}`,
    email: renderEmail({
      subject: `Salary received: ${formatNaira(event.amountKobo)}`,
      heading: "Your salary has arrived",
      paragraphs: [
        `${formatNaira(event.amountKobo)} landed in your PaySplit salary account. We're splitting it according to your active rules.`,
      ],
      cta: { label: "View dashboard", url: `${deps.appUrl}/dashboard` },
    }),
  });

  const eligible = checkEligibility(eligibilitySubject(user), "run_split");
  if (!eligible.ok) {
    await notify(deps.db, deps.email, {
      userId: user.id,
      type: "salary.split_blocked",
      title: "Salary received — split on hold",
      body: `${eligible.reason} Your money is safe in your salary account and will be split once you're verified.`,
      link: "/onboarding/kyc",
      dedupeKey: `split_blocked:${salaryPaymentId}`,
    });
    return { salaryPaymentId, note: "split blocked: not eligible" };
  }

  try {
    const run = await runSplit(
      { db: deps.db, provider: deps.provider },
      {
        userId: user.id,
        trigger: deps.initiatedByAdminId ? "admin_payin" : "automatic",
        salaryPaymentId,
        idempotencyKey: `auto:${salaryPaymentId}`,
        actor: deps.initiatedByAdminId
          ? { userId: deps.initiatedByAdminId, role: "admin" }
          : { userId: null, role: "system" },
      },
    );
    await notifySplitResult(deps, user.id, run.executionId);
    return { salaryPaymentId, executionId: run.executionId };
  } catch (e) {
    if (
      e instanceof DomainError &&
      (e.code === "NO_ACTIVE_RULES" || e.code === "NOTHING_TO_SPLIT")
    ) {
      return { salaryPaymentId, note: e.message };
    }
    throw e;
  }
}

export async function notifySplitResult(
  deps: Pick<WebhookDeps, "db" | "email" | "appUrl">,
  userId: string,
  executionId: string,
) {
  const [e] = await deps.db
    .select()
    .from(splitExecutions)
    .where(eq(splitExecutions.id, executionId));
  if (!e) return;
  const allocated = e.totalToWalletsKobo + e.totalToBeneficiariesKobo;
  const type =
    e.status === "successful"
      ? "split.completed"
      : e.status === "failed"
        ? "split.failed"
        : "split.partial";
  const title =
    e.status === "successful"
      ? "Salary split completed"
      : e.status === "failed"
        ? "Salary split could not run"
        : "Salary split partly completed";
  const body = `${formatNaira(allocated)} allocated, ${formatNaira(e.remainingKobo)} left in your salary account.${e.status === "partially_completed" ? " Some rules were skipped — see details." : e.status === "pending" ? " Some transfers are still being confirmed." : ""}`;
  await notify(deps.db, deps.email, {
    userId,
    type,
    title,
    body,
    link: `/split-rules/history/${executionId}`,
    dedupeKey: `split_result:${executionId}`,
    email: renderEmail({
      subject: title,
      heading: title,
      paragraphs: [body],
      cta: { label: "See the breakdown", url: `${deps.appUrl}/split-rules/history/${executionId}` },
    }),
  });
}
