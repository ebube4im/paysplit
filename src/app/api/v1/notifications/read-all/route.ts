import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { markRead } from "@/server/services/notifications";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  await markRead(getDb(), user.id);
  return json({ ok: true });
});
