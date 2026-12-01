import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { clientInfo, json, parseBody, route } from "@/server/http";
import { DomainError } from "@/server/core/errors";
import { ProviderRejectedError } from "@/server/ports/PaymentProvider";
import { getPaymentProvider } from "@/server/providers";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { createBeneficiary, listBeneficiaries } from "@/server/services/destinations";
import { createBeneficiarySchema } from "@/shared/schemas/destinations";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json({ beneficiaries: await listBeneficiaries(getDb(), user.id) });
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  await enforceRateLimit("account_resolve", user.id);
  const input = await parseBody(req, createBeneficiarySchema);
  try {
    const beneficiary = await getDb().transaction((tx) =>
      createBeneficiary(tx, getPaymentProvider(), user, input, clientInfo(req)),
    );
    return json({ beneficiary }, { status: 201 });
  } catch (e) {
    if (e instanceof ProviderRejectedError) {
      throw new DomainError("VALIDATION", "We could not verify that account.", {
        accountNumber: "Account not found",
      });
    }
    throw e;
  }
});
