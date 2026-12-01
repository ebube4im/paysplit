import type { DbOrTx } from "@/server/db";
import { auditLogs } from "@/server/db/schema";

export type ActorRole = "user" | "admin" | "system";

export interface AuditEntry {
  actorUserId?: string | null;
  actorRole: ActorRole;
  action: string; // e.g. "split.run", "wallet.create", "auth.sign_in"
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>; // NEVER PII (no BVN/NIN/account numbers/emails)
  ip?: string | null;
  userAgent?: string | null;
}

/** Keys that must never be written to the audit log. */
const FORBIDDEN_KEYS = /bvn|nin|account_?number|password|token|secret|email|phone/i;

function sanitize(meta: Record<string, unknown> | undefined) {
  if (!meta) return undefined;
  return JSON.parse(
    JSON.stringify(meta, (k, v) => {
      if (k && FORBIDDEN_KEYS.test(k)) return "[REDACTED]";
      return typeof v === "bigint" ? v.toString() : v;
    }),
  ) as Record<string, unknown>;
}

/** Append an audit record. Pass the open transaction so it commits atomically with the change. */
export async function writeAudit(db: DbOrTx, entry: AuditEntry) {
  await db.insert(auditLogs).values({
    actorUserId: entry.actorUserId ?? null,
    actorRole: entry.actorRole,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    metadata: sanitize(entry.metadata),
    ip: entry.ip ?? null,
    userAgent: entry.userAgent ?? null,
  });
}

export const __test = { sanitize };
