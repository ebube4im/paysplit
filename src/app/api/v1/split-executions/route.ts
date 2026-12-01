import { requireUser } from "@/server/auth/session";
import { DomainError } from "@/server/core/errors";
import { getDb } from "@/server/db";
import { json, parseBody, route } from "@/server/http";
import { getPaymentProvider } from "@/server/providers";
import { listExecutions, runNow } from "@/server/services/executions";
import { runSplitSchema } from "@/shared/schemas/destinations";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json({ executions: await listExecutions(getDb(), user.id) });
});

/** Run Now. Requires an Idempotency-Key header: retries with the same key never re-run. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const key = req.headers.get("idempotency-key")?.trim();
  if (!key || key.length > 200) {
    throw new DomainError("VALIDATION", "Idempotency-Key header is required", {
      "Idempotency-Key": "Required",
    });
  }
  const { salaryPaymentId } = await parseBody(req, runSplitSchema);
  const execution = await runNow(
    { db: getDb(), provider: getPaymentProvider() },
    user,
    key,
    salaryPaymentId,
  );
  return json({ execution }, { status: 201 });
});
