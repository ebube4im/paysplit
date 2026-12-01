import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { clientInfo, json, parseBody, route } from "@/server/http";
import { deleteRule, getRule, updateRule } from "@/server/services/rules";
import { updateRuleSchema } from "@/shared/schemas/destinations";

type P = { params: Promise<{ id: string }> };

export const GET = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  return json({ rule: await getRule(getDb(), user.id, (await params).id) });
});

export const PATCH = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  const input = await parseBody(req, updateRuleSchema);
  const { id } = await params;
  const rule = await getDb().transaction((tx) => updateRule(tx, user, id, input, clientInfo(req)));
  return json({ rule });
});

export const DELETE = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  const { id } = await params;
  await getDb().transaction((tx) => deleteRule(tx, user, id, clientInfo(req)));
  return json({ ok: true });
});
