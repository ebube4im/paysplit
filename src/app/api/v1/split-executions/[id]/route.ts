import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { getExecution } from "@/server/services/executions";

type P = { params: Promise<{ id: string }> };

export const GET = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  return json({ execution: await getExecution(getDb(), user.id, (await params).id) });
});
