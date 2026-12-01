import { clientInfo, json, parseBody, route } from "@/server/http";
import { signIn } from "@/server/services/auth";
import { signInSchema } from "@/shared/schemas/auth";

export const POST = route(async (req) => {
  const input = await parseBody(req, signInSchema);
  return json(await signIn(input, clientInfo(req)));
});
