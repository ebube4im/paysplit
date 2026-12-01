import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { clientInfo, json, route } from "@/server/http";
import { revealBeneficiaryAccount } from "@/server/services/destinations";

type P = { params: Promise<{ id: string }> };

export const POST = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  return json(await revealBeneficiaryAccount(getDb(), user, (await params).id, clientInfo(req)));
});
