import { z } from "zod";
import { requireAdmin } from "@/server/auth/session";
import { DomainError } from "@/server/core/errors";
import { getDb } from "@/server/db";
import { json, parseBody, route } from "@/server/http";
import { appUrl, getEmailProvider, getPaymentProvider } from "@/server/providers";
import { adminListPayins, adminPayIn } from "@/server/services/admin";
import { koboString } from "@/shared/schemas/destinations";

const schema = z.object({ userId: z.uuid(), amountKobo: koboString });

export const GET = route(async (req) => {
  await requireAdmin(req);
  return json({ payins: await adminListPayins(getDb()) });
});

export const POST = route(async (req) => {
  const admin = await requireAdmin(req);
  const { userId, amountKobo } = await parseBody(req, schema);
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) throw new DomainError("PROVIDER_UNAVAILABLE", "Payments are not configured.");
  const run = await adminPayIn(
    {
      db: getDb(),
      provider: getPaymentProvider(),
      email: getEmailProvider(),
      appUrl: appUrl(),
      webhookSecret: secret,
    },
    admin,
    { userId, amountKobo: BigInt(amountKobo) },
  );
  return json({ run }, { status: 201 });
});
