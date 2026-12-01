import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { markRead } from "@/server/services/notifications";

type P = { params: Promise<{ id: string }> };

export const POST = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  await markRead(getDb(), user.id, (await params).id);
  return json({ ok: true });
});
