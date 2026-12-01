import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { clientInfo, json, parseBody, route } from "@/server/http";
import { createWallet, listWallets } from "@/server/services/destinations";
import { createWalletSchema } from "@/shared/schemas/destinations";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json({ wallets: await listWallets(getDb(), user.id) });
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const input = await parseBody(req, createWalletSchema);
  const wallet = await getDb().transaction((tx) => createWallet(tx, user, input, clientInfo(req)));
  return json({ wallet }, { status: 201 });
});
