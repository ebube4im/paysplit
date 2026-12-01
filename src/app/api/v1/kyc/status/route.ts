import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { getKycStatus } from "@/server/services/kyc";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json({ kyc: await getKycStatus(getDb(), user) });
});
