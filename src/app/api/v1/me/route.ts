import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { clientInfo, json, parseBody, route } from "@/server/http";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { publicProfile, updateProfile } from "@/server/services/users";
import { updateProfileSchema } from "@/shared/schemas/profile";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json({ user: publicProfile(user) });
});

export const PATCH = route(async (req) => {
  const user = await requireUser(req);
  await enforceRateLimit("profile_update", user.id);
  const input = await parseBody(req, updateProfileSchema);
  const { ip, userAgent } = clientInfo(req);
  const updated = await getDb().transaction((tx) =>
    updateProfile(tx, user, input, { ip, userAgent }),
  );
  return json({ user: publicProfile(updated) });
});
