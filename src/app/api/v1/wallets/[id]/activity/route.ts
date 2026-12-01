import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { walletActivity } from "@/server/services/destinations";

type P = { params: Promise<{ id: string }> };

export const GET = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  return json({ activity: await walletActivity(getDb(), user.id, (await params).id) });
});
