import { clientInfo, json, parseBody, route } from "@/server/http";
import { signUp } from "@/server/services/auth";
import { signUpSchema } from "@/shared/schemas/auth";

export const POST = route(async (req) => {
  const input = await parseBody(req, signUpSchema);
  const r = await signUp(input, clientInfo(req));
  return json({ ok: true, email: r.email, next: "verify_email" }, { status: 201 });
});
