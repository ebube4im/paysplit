import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { appUrl, getEmailProvider, getPaymentProvider } from "@/server/providers";
import { runDailyJob } from "@/server/services/cron";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(req: Request) {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  return (
    !!secret && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want))
  );
}

/** Vercel Cron (daily 06:00 UTC = 07:00 Lagos). Requires Authorization: Bearer CRON_SECRET. */
export async function GET(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const report = await runDailyJob({
    db: getDb(),
    provider: getPaymentProvider(),
    email: getEmailProvider(),
    appUrl: appUrl(),
  });
  return NextResponse.json({ ok: true, report });
}
