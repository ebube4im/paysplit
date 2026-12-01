import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { getSalaryAccount } from "@/server/services/salary-account";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json({ salaryAccount: await getSalaryAccount(getDb(), user) });
});
