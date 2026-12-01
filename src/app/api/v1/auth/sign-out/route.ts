import { getSessionUser } from "@/server/auth/session";
import { clientInfo, json, route } from "@/server/http";
import { signOut } from "@/server/services/auth";

export const POST = route(async (req) => {
  const s = await getSessionUser(req).catch(() => null);
  await signOut(clientInfo(req), s?.user.id);
  return json({ ok: true });
});
