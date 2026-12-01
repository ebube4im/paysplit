import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { clientInfo, json, route } from "@/server/http";
import { setRuleStatus } from "@/server/services/rules";

type P = { params: Promise<{ id: string }> };

export const POST = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  const { id } = await params;
  const rule = await getDb().transaction((tx) =>
    setRuleStatus(tx, user, id, "paused", clientInfo(req)),
  );
  return json({ rule });
});
