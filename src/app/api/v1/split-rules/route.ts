import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { clientInfo, json, parseBody, route } from "@/server/http";
import { createRule, listRules } from "@/server/services/rules";
import { createRuleSchema } from "@/shared/schemas/destinations";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json(await listRules(getDb(), user));
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const input = await parseBody(req, createRuleSchema);
  const rule = await getDb().transaction((tx) => createRule(tx, user, input, clientInfo(req)));
  return json({ rule }, { status: 201 });
});
