import { z } from "zod";
import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, parseQuery, route } from "@/server/http";
import { writeAudit } from "@/server/security/audit";
import { statement, statementCsv } from "@/server/services/transactions";

const schema = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  format: z.enum(["csv", "json"]).default("csv"),
});

/** GET /api/v1/statements?from=YYYY-MM-DD&to=YYYY-MM-DD&format=csv|json (to is inclusive). */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  const q = parseQuery(req, schema);
  const from = new Date(`${q.from}T00:00:00+01:00`);
  const to = new Date(new Date(`${q.to}T00:00:00+01:00`).getTime() + 86_400_000);
  const s = await statement(getDb(), user.id, from, to);
  await writeAudit(getDb(), {
    actorUserId: user.id,
    actorRole: "user",
    action: "statement.download",
    metadata: { from: q.from, to: q.to, format: q.format },
  });
  if (q.format === "json") return json({ statement: s });
  return new Response(statementCsv(s, from, to), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="paysplit-statement-${q.from}-to-${q.to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
