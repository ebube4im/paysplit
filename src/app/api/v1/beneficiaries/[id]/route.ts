import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { clientInfo, json, parseBody, route } from "@/server/http";
import {
  archiveBeneficiary,
  getBeneficiary,
  updateBeneficiary,
} from "@/server/services/destinations";
import { updateBeneficiarySchema } from "@/shared/schemas/destinations";

type P = { params: Promise<{ id: string }> };

export const GET = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  return json({ beneficiary: await getBeneficiary(getDb(), user.id, (await params).id) });
});

export const PATCH = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  const input = await parseBody(req, updateBeneficiarySchema);
  const { id } = await params;
  const beneficiary = await getDb().transaction((tx) =>
    updateBeneficiary(tx, user, id, input, clientInfo(req)),
  );
  return json({ beneficiary });
});

export const DELETE = route<P>(async (req, { params }) => {
  const user = await requireUser(req);
  const { id } = await params;
  await getDb().transaction((tx) => archiveBeneficiary(tx, user, id, clientInfo(req)));
  return json({ ok: true });
});
