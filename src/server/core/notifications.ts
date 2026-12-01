/**
 * Notifications (PLAN.md §2, §7): one event -> an in-app notification and, optionally, an email.
 * Idempotent by `dedupeKey` (unique): the same event never notifies twice, even if the code path
 * that raises it runs again (webhook replays, cron re-runs).
 *
 * Mandatory notices (security, verification results, failed transfers) ignore preferences.
 * The email provider is injected (port), so core never depends on a vendor.
 */
import { and, eq } from "drizzle-orm";
import type { DbOrTx } from "@/server/db";
import { notificationPreferences, notifications, users } from "@/server/db/schema";
import { logger } from "@/server/logger";
import type { EmailProvider } from "@/server/ports/EmailProvider";
import type { RenderedEmail } from "@/server/email/templates";

export type NotificationType =
  | "security.new_login"
  | "kyc.approved"
  | "kyc.rejected"
  | "kyc.action_required"
  | "salary.received"
  | "salary.split_blocked"
  | "split.completed"
  | "split.partial"
  | "split.failed"
  | "transfer.failed"
  | "transfer.retrying"
  | "transfer.receipt"
  | "split.upcoming"
  | "salary.awaited"
  | "summary.monthly";

/** Types users cannot switch off (PLAN.md §7). */
export const MANDATORY_TYPES: ReadonlySet<NotificationType> = new Set([
  "security.new_login",
  "kyc.approved",
  "kyc.rejected",
  "kyc.action_required",
  "transfer.failed",
]);

export interface NotifyInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  link?: string;
  dedupeKey: string;
  email?: RenderedEmail;
}

async function isEnabled(
  db: DbOrTx,
  userId: string,
  channel: "email" | "in_app",
  type: NotificationType,
) {
  if (MANDATORY_TYPES.has(type)) return true;
  const [pref] = await db
    .select({ enabled: notificationPreferences.enabled })
    .from(notificationPreferences)
    .where(
      and(
        eq(notificationPreferences.userId, userId),
        eq(notificationPreferences.channel, channel),
        eq(notificationPreferences.eventType, type),
      ),
    );
  return pref?.enabled ?? true; // default on
}

/**
 * Record (once) and deliver a notification. Returns `created: false` for duplicates.
 * Email failures are logged, never thrown: the in-app record is the source of truth and the
 * email can be retried (emailSentAt stays null).
 */
export async function notify(
  db: DbOrTx,
  email: EmailProvider | null,
  input: NotifyInput,
): Promise<{ created: boolean; emailed: boolean }> {
  const inApp = await isEnabled(db, input.userId, "in_app", input.type);
  const inserted = await db
    .insert(notifications)
    .values({
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link,
      dedupeKey: input.dedupeKey,
      // A disabled in-app channel still records the event (for dedupe) but marks it read.
      readAt: inApp ? null : new Date(),
    })
    .onConflictDoNothing({ target: notifications.dedupeKey })
    .returning({ id: notifications.id });
  if (!inserted.length) return { created: false, emailed: false };

  if (!input.email || !email || !(await isEnabled(db, input.userId, "email", input.type))) {
    return { created: true, emailed: false };
  }
  const [user] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, input.userId));
  if (!user) return { created: true, emailed: false };
  try {
    await email.send({ to: user.email, ...input.email, idempotencyKey: input.dedupeKey });
    await db
      .update(notifications)
      .set({ emailSentAt: new Date() })
      .where(eq(notifications.id, inserted[0].id));
    return { created: true, emailed: true };
  } catch (e) {
    logger.error({ type: input.type, err: (e as Error).message }, "notify: email send failed");
    return { created: true, emailed: false };
  }
}
