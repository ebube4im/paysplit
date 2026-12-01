import { requireAdmin } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { adminAuditLogs } from "@/server/services/admin";

export const GET = route(async (req) => {
  await requireAdmin(req);
  return json({ auditLogs: await adminAuditLogs(getDb()) });
});
