/**
 * Auth service: wraps Supabase Auth so every auth action goes through our server, where it is
 * rate-limited, audited and (for sign-in) checked for new devices. The browser never talks to
 * Supabase Auth directly.
 */
import type { AuthError } from "@supabase/supabase-js";
import { DomainError } from "@/server/core/errors";
import { getDb } from "@/server/db";
import { logger } from "@/server/logger";
import { appUrl, getEmailProvider } from "@/server/providers";
import { writeAudit } from "@/server/security/audit";
import { hashPii } from "@/server/security/crypto";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { recordSignIn } from "@/server/services/login-events";
import { ensureUserMirror } from "@/server/services/users";
import { supabaseServer } from "@/server/auth/supabase";
import type { SignInInput, SignUpInput } from "@/shared/schemas/auth";

interface Ctx {
  ip: string;
  userAgent: string;
}

/** Map Supabase Auth errors to our error codes without leaking whether an account exists. */
function mapAuthError(e: AuthError): DomainError {
  const code = e.code ?? "";
  if (code === "weak_password") {
    return new DomainError("VALIDATION", e.message, { password: e.message });
  }
  if (code.includes("rate_limit") || e.status === 429) {
    return new DomainError(
      "RATE_LIMITED",
      "Too many attempts. Please wait a moment and try again.",
    );
  }
  if (code === "email_not_confirmed") {
    return new DomainError(
      "EMAIL_NOT_VERIFIED",
      "Please verify your email address before signing in.",
    );
  }
  if (code === "invalid_credentials") {
    return new DomainError("UNAUTHENTICATED", "Incorrect email or password.");
  }
  if (code === "same_password") {
    return new DomainError("VALIDATION", "Choose a password you haven't used before.", {
      password: "Must be different from your current password",
    });
  }
  logger.warn({ code, status: e.status }, "auth: unexpected Supabase error");
  return new DomainError(
    "PROVIDER_UNAVAILABLE",
    "Authentication is temporarily unavailable. Please try again.",
  );
}

const emailKey = (email: string) => hashPii(`email:${email}`).slice(0, 32);

export async function signUp(input: SignUpInput, ctx: Ctx) {
  await enforceRateLimit("sign_up", ctx.ip);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      data: { first_name: input.firstName, last_name: input.lastName },
      emailRedirectTo: appUrl("/auth/confirm?next=/onboarding"),
    },
  });
  if (error) throw mapAuthError(error);
  // With email confirmation on, Supabase returns an obfuscated user for existing emails, so
  // the response is identical either way (no account enumeration).
  if (data.user && data.user.identities?.length) {
    await ensureUserMirror(getDb(), {
      id: data.user.id,
      email: input.email,
      emailConfirmedAt: data.user.email_confirmed_at ?? null,
      firstName: input.firstName,
      lastName: input.lastName,
    });
    await writeAudit(getDb(), {
      actorUserId: data.user.id,
      actorRole: "user",
      action: "auth.sign_up",
      targetType: "user",
      targetId: data.user.id,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }
  return { email: input.email };
}

export async function signIn(input: SignInInput, ctx: Ctx) {
  await enforceRateLimit("sign_in", `${ctx.ip}:${emailKey(input.email)}`);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithPassword(input);
  if (error) {
    await writeAudit(getDb(), {
      actorRole: "user",
      action: "auth.sign_in_failed",
      targetType: "email_hash",
      targetId: emailKey(input.email),
      metadata: { reason: error.code ?? "unknown" },
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    throw mapAuthError(error);
  }
  const u = data.user;
  const meta = (u.user_metadata ?? {}) as { first_name?: string; last_name?: string };
  const user = await ensureUserMirror(getDb(), {
    id: u.id,
    email: u.email ?? input.email,
    emailConfirmedAt: u.email_confirmed_at ?? null,
    firstName: meta.first_name,
    lastName: meta.last_name,
  });
  if (user.closedAt) {
    await supabase.auth.signOut();
    throw new DomainError("ACCOUNT_CLOSED", "This account is closed.");
  }
  await recordSignIn(getDb(), getEmailProvider(), {
    userId: user.id,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
    appUrl: appUrl(),
  });
  return {
    user: { id: user.id, firstName: user.firstName, role: user.role },
    // Returned for API clients (Bearer auth). Browsers use the httpOnly cookie instead.
    session: {
      accessToken: data.session.access_token,
      expiresAt: data.session.expires_at,
    },
  };
}

export async function signOut(ctx: Ctx, userId?: string) {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  if (userId) {
    await writeAudit(getDb(), {
      actorUserId: userId,
      actorRole: "user",
      action: "auth.sign_out",
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }
}

export async function resendVerification(email: string, ctx: Ctx) {
  await enforceRateLimit("resend_verification", `${ctx.ip}:${emailKey(email)}`);
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: appUrl("/auth/confirm?next=/onboarding") },
  });
  // Only surface rate limits; everything else is silent to avoid account enumeration.
  if (error && (error.code?.includes("rate_limit") || error.status === 429))
    throw mapAuthError(error);
}

export async function requestPasswordReset(email: string, ctx: Ctx) {
  await enforceRateLimit("password_reset", `${ctx.ip}:${emailKey(email)}`);
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: appUrl("/auth/confirm?next=/reset-password"),
  });
  if (error && (error.code?.includes("rate_limit") || error.status === 429))
    throw mapAuthError(error);
  await writeAudit(getDb(), {
    actorRole: "user",
    action: "auth.password_reset_requested",
    targetType: "email_hash",
    targetId: emailKey(email),
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
}

/** Requires the short-lived recovery session established by /auth/confirm. */
export async function resetPassword(password: string, ctx: Ctx) {
  await enforceRateLimit("password_reset", ctx.ip);
  const supabase = await supabaseServer();
  const { data: who } = await supabase.auth.getUser();
  if (!who.user) {
    throw new DomainError("UNAUTHENTICATED", "Your reset link has expired. Request a new one.");
  }
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw mapAuthError(error);
  await writeAudit(getDb(), {
    actorUserId: who.user.id,
    actorRole: "user",
    action: "auth.password_changed",
    targetType: "user",
    targetId: who.user.id,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
}
