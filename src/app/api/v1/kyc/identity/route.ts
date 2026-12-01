import { z } from "zod";
import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { clientInfo, json, parseBody, route } from "@/server/http";
import { getVerificationProvider } from "@/server/region-router";
import { submitIdentity } from "@/server/services/kyc";

const schema = z.object({
  method: z.enum(["bvn", "nin"]),
  idNumber: z.string().regex(/^\d{11}$/, "Must be 11 digits"),
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const input = await parseBody(req, schema);
  const kyc = await submitIdentity(
    getDb(),
    getVerificationProvider(user.country),
    user,
    input,
    clientInfo(req),
  );
  return json({ kyc });
});
