import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { supabaseServer } from "@/server/auth/supabase";
import { getDb } from "@/server/db";
import { logger } from "@/server/logger";
import { ensureUserMirror } from "@/server/services/users";

/** Only allow redirects to our own paths (no open redirect). */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

/**
 * Landing point for Supabase email links (sign-up confirmation and password recovery).
 * Supports both the token_hash flow (works across browsers/devices) and the PKCE `code` flow.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const code = url.searchParams.get("code");
  const next = safeNext(url.searchParams.get("next"));
  const supabase = await supabaseServer();

  let ok = false;
  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    ok = !error;
    if (error) logger.warn({ code: error.code }, "auth/confirm: verifyOtp failed");
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = !error;
    if (error) logger.warn({ code: error.code }, "auth/confirm: code exchange failed");
  }

  if (!ok) {
    const dest =
      type === "recovery" || next === "/reset-password" ? "/forgot-password" : "/verify-email";
    return NextResponse.redirect(new URL(`${dest}?error=link_expired`, url.origin));
  }

  const { data } = await supabase.auth.getUser();
  if (data.user?.email) {
    const meta = (data.user.user_metadata ?? {}) as { first_name?: string; last_name?: string };
    await ensureUserMirror(getDb(), {
      id: data.user.id,
      email: data.user.email,
      emailConfirmedAt: data.user.email_confirmed_at ?? null,
      firstName: meta.first_name,
      lastName: meta.last_name,
    });
  }
  return NextResponse.redirect(new URL(next, url.origin));
}
