import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { clientInfo, json, parseBody, route } from "@/server/http";
import { archiveWallet, getWallet, updateWallet } from "@/server/services/destinations";
import { updateWalletSchema } from "@/shared/schemas/destinations";

type P = { params: Promise<{ id: string }> };

export const GET = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  return json({ wallet: await getWallet(getDb(), user.id, (await params).id) });
});

export const PATCH = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  const input = await parseBody(req, updateWalletSchema);
  const { id } = await params;
  const wallet = await getDb().transaction((tx) =>
    updateWallet(tx, user, id, input, clientInfo(req)),
  );
  return json({ wallet });
});

export const DELETE = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  const { id } = await params;
  await getDb().transaction((tx) => archiveWallet(tx, user, id, clientInfo(req)));
  return json({ ok: true });
});
