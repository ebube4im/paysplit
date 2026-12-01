/**
 * Authentication for API routes and server components.
 *
 * `requireUser(req)` accepts EITHER the Supabase session cookie (browser) OR an
 * `Authorization: Bearer <supabase access token>` header (curl/Postman/scripts), so the
 * `/api/v1` API is usable without the web UI (PLAN.md §8).
 */
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { cache } from "react";
import { DomainError } from "@/server/core/errors";
import { getDb } from "@/server/db";
import { type UserRow, ensureUserMirror } from "@/server/services/users";
import { supabaseServer, supabaseStateless } from "./supabase";

function identityFrom(u: SupabaseUser) {
  const meta = (u.user_metadata ?? {}) as { first_name?: string; last_name?: string };
  return {
    id: u.id,
    email: u.email ?? "",
    emailConfirmedAt: u.email_confirmed_at ?? null,
    firstName: meta.first_name,
    lastName: meta.last_name,
  };
}

async function authUserFromRequest(req?: Request): Promise<SupabaseUser | null> {
  const header = req?.headers.get("authorization");
  if (header?.startsWith("Bearer ")) {
    const { data, error } = await supabaseStateless().auth.getUser(header.slice(7).trim());
    return error ? null : data.user;
  }
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.getUser(); // validates the JWT with Supabase
  return error ? null : data.user;
}

export interface SessionUser {
  user: UserRow;
}

export async function getSessionUser(req?: Request): Promise<SessionUser | null> {
  const authUser = await authUserFromRequest(req);
  if (!authUser?.email) return null;
  const user = await ensureUserMirror(getDb(), identityFrom(authUser));
  return { user };
}

/** Deduplicated per request for server components. */
export const getCurrentUser = cache(async () => (await getSessionUser())?.user ?? null);

export async function requireUser(req?: Request): Promise<UserRow> {
  const s = await getSessionUser(req);
  if (!s) throw new DomainError("UNAUTHENTICATED", "Please sign in to continue.");
  if (s.user.closedAt) throw new DomainError("ACCOUNT_CLOSED", "This account is closed.");
  if (!s.user.emailVerifiedAt)
    throw new DomainError("EMAIL_NOT_VERIFIED", "Verify your email address first.");
  return s.user;
}

/** Admin-only: non-admins get 404 so the admin surface is not discoverable. */
export async function requireAdmin(req?: Request): Promise<UserRow> {
  const user = await requireUser(req).catch(() => null);
  if (!user || user.role !== "admin") throw new DomainError("NOT_FOUND", "Not found");
  return user;
}
