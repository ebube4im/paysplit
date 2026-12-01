import { requireAdmin } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { getPaymentProvider } from "@/server/providers";
import { writeAudit } from "@/server/security/audit";
import { runReconciliation } from "@/server/services/reconciliation";

/** Reconcile the last 7 days against the provider. */
export const POST = route(async (req) => {
  const admin = await requireAdmin(req);
  const to = new Date();
  const from = new Date(to.getTime() - 7 * 86_400_000);
  const result = await runReconciliation(
    { db: getDb(), provider: getPaymentProvider() },
    { from, to },
    `admin:${admin.id}`,
  );
  await writeAudit(getDb(), {
    actorUserId: admin.id,
    actorRole: "admin",
    action: "admin.reconciliation_run",
    metadata: result,
  });
  return json({ result });
});
