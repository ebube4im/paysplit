import { z } from "zod";
import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, parseQuery, route } from "@/server/http";
import { listTransactions } from "@/server/services/transactions";

const schema = z.object({
  type: z.enum(["salary", "wallet", "transfer", "reversal"]).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  q: z.string().max(100).optional(),
});

export const GET = route(async (req) => {
  const user = await requireUser(req);
  const f = parseQuery(req, schema);
  const transactions = await listTransactions(getDb(), user.id, {
    type: f.type,
    q: f.q,
    from: f.from ? new Date(`${f.from}T00:00:00+01:00`) : undefined,
    to: f.to ? new Date(new Date(`${f.to}T00:00:00+01:00`).getTime() + 86_400_000) : undefined,
  });
  return json({ transactions });
});
