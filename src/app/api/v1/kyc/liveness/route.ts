import { z } from "zod";
import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { clientInfo, json, parseBody, route } from "@/server/http";
import { appUrl, getEmailProvider, getPaymentProvider } from "@/server/providers";
import { getVerificationProvider } from "@/server/region-router";
import { submitLiveness } from "@/server/services/kyc";

const schema = z.object({
  image: z
    .string()
    .min(1000, "Capture a selfie first")
    .max(4_000_000, "Image too large")
    .regex(/^(data:image\/(jpeg|png|webp);base64,)?[A-Za-z0-9+/=]+$/, "Invalid image"),
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const { image } = await parseBody(req, schema);
  let payments = null;
  try {
    payments = getPaymentProvider();
  } catch {
    payments = null; // provisioning can be retried later from Settings
  }
  const kyc = await submitLiveness(
    {
      db: getDb(),
      provider: getVerificationProvider(user.country),
      payments,
      email: getEmailProvider(),
      appUrl: appUrl(),
    },
    user,
    image,
    clientInfo(req),
  );
  return json({ kyc });
});
