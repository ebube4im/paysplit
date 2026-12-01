import { requireAdmin } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { reconciliationOverview } from "@/server/services/reconciliation";

export const GET = route(async (req) => {
  await requireAdmin(req);
  return json(await reconciliationOverview(getDb()));
});
