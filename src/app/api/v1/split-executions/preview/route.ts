import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, parseBody, route } from "@/server/http";
import { previewSplit } from "@/server/services/executions";
import { runSplitSchema } from "@/shared/schemas/destinations";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const { salaryPaymentId } = await parseBody(req, runSplitSchema);
  return json({ preview: await previewSplit(getDb(), user, salaryPaymentId) });
});
