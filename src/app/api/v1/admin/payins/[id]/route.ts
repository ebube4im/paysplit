import { requireAdmin } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { adminPayinDetail } from "@/server/services/admin";

type P = { params: Promise<{ id: string }> };

export const GET = route<P>(async (req, { params }) => {
  await requireAdmin(req);
  return json({ run: await adminPayinDetail(getDb(), (await params).id) });
});
