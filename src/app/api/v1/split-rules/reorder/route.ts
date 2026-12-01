import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { clientInfo, json, parseBody, route } from "@/server/http";
import { reorderRules } from "@/server/services/rules";
import { reorderRulesSchema } from "@/shared/schemas/destinations";

export const PATCH = route(async (req) => {
  const user = await requireUser(req);
  const { order } = await parseBody(req, reorderRulesSchema);
  return json(await getDb().transaction((tx) => reorderRules(tx, user, order, clientInfo(req))));
});
