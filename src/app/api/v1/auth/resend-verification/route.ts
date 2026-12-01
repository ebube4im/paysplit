import { clientInfo, json, parseBody, route } from "@/server/http";
import { resendVerification } from "@/server/services/auth";
import { emailOnlySchema } from "@/shared/schemas/auth";

export const POST = route(async (req) => {
  const { email } = await parseBody(req, emailOnlySchema);
  await resendVerification(email, clientInfo(req));
  // Same response whether or not the account exists.
  return json({ ok: true });
});
