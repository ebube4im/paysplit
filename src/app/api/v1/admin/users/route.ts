import { requireAdmin } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { adminListUsers } from "@/server/services/admin";

export const GET = route(async (req) => {
  await requireAdmin(req);
  const q = new URL(req.url).searchParams.get("q") ?? undefined;
  return json({ users: await adminListUsers(getDb(), q?.slice(0, 100)) });
});
