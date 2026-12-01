import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { logger } from "@/server/logger";
import { appUrl, getEmailProvider, getPaymentProvider } from "@/server/providers";
import { handlePaymentWebhook } from "@/server/services/payments-webhook";

export const dynamic = "force-dynamic";

/** Paystack webhook. Signature is verified over the RAW body before anything else. */
export async function POST(req: Request) {
  const raw = await req.text();
  try {
    const r = await handlePaymentWebhook(
      { db: getDb(), provider: getPaymentProvider(), email: getEmailProvider(), appUrl: appUrl() },
      raw,
      req.headers,
    );
    if (r.status === 401) return NextResponse.json({ error: "invalid signature" }, { status: 401 });
    return NextResponse.json({ ok: true, duplicate: r.duplicate });
  } catch (e) {
    logger.error({ err: (e as Error).message }, "paystack webhook failed");
    // 500 -> Paystack retries; processing is idempotent so retries are safe.
    return NextResponse.json({ error: "processing failed" }, { status: 500 });
  }
}
