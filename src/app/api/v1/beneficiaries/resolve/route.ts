import { requireUser } from "@/server/auth/session";
import { DomainError } from "@/server/core/errors";
import { json, parseBody, route } from "@/server/http";
import { ProviderRejectedError } from "@/server/ports/PaymentProvider";
import { getPaymentProvider } from "@/server/providers";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { resolveAccountSchema } from "@/shared/schemas/destinations";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  await enforceRateLimit("account_resolve", user.id);
  const { accountNumber, bankCode } = await parseBody(req, resolveAccountSchema);
  try {
    const r = await getPaymentProvider().resolveAccount(accountNumber, bankCode);
    return json({ accountName: r.accountName });
  } catch (e) {
    if (e instanceof ProviderRejectedError) {
      throw new DomainError(
        "VALIDATION",
        "We could not find that account. Check the number and bank.",
        {
          accountNumber: "Account not found",
        },
      );
    }
    throw e;
  }
});
