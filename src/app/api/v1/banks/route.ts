import { requireUser } from "@/server/auth/session";
import { json, route } from "@/server/http";
import { getPaymentProvider } from "@/server/providers";

export const GET = route(async (req) => {
  await requireUser(req);
  return json({ banks: await getPaymentProvider().listBanks() });
});
