import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { getOnboarding } from "@/server/services/users";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json(await getOnboarding(getDb(), user));
});
