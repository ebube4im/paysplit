import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { getPaymentProvider } from "@/server/providers";
import { provisionSalaryAccount } from "@/server/services/salary-account";

/** Eligibility-gated (KYC approved) and idempotent. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  return json({ salaryAccount: await provisionSalaryAccount(getDb(), getPaymentProvider(), user) });
});
