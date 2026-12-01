import { clientInfo, json, parseBody, route } from "@/server/http";
import { requestPasswordReset } from "@/server/services/auth";
import { emailOnlySchema } from "@/shared/schemas/auth";

export const POST = route(async (req) => {
  const { email } = await parseBody(req, emailOnlySchema);
  await requestPasswordReset(email, clientInfo(req));
  return json({ ok: true });
});
