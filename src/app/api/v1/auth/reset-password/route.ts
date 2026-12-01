import { clientInfo, json, parseBody, route } from "@/server/http";
import { resetPassword } from "@/server/services/auth";
import { resetPasswordSchema } from "@/shared/schemas/auth";

export const POST = route(async (req) => {
  const { password } = await parseBody(req, resetPasswordSchema);
  await resetPassword(password, clientInfo(req));
  return json({ ok: true });
});
