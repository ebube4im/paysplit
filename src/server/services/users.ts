import { and, count, eq, isNull, sql } from "drizzle-orm";
import { DomainError } from "@/server/core/errors";
import type { DbOrTx } from "@/server/db";
import { beneficiaries, splitRules, users, virtualAccounts, wallets } from "@/server/db/schema";
import { writeAudit } from "@/server/security/audit";
import { type UpdateProfileInput, toE164 } from "@/shared/schemas/profile";

export type UserRow = typeof users.$inferSelect;

export interface AuthIdentity {
  id: string;
  email: string;
  emailConfirmedAt: string | null;
  firstName?: string;
  lastName?: string;
}

/**
 * Mirror the Supabase auth user into `users` (idempotent). Called on every authenticated
 * request path that needs the profile; keeps email + verification time in sync.
 */
export async function ensureUserMirror(db: DbOrTx, a: AuthIdentity): Promise<UserRow> {
  const verifiedAt = a.emailConfirmedAt ? new Date(a.emailConfirmedAt) : null;
  // Fast path (every request): read-only when nothing changed.
  const [existing] = await db.select().from(users).where(eq(users.id, a.id));
  if (
    existing &&
    existing.email === a.email.toLowerCase() &&
    (existing.emailVerifiedAt || !verifiedAt)
  ) {
    return existing;
  }
  const [row] = await db
    .insert(users)
    .values({
      id: a.id,
      email: a.email.toLowerCase(),
      firstName: a.firstName?.trim() || "",
      lastName: a.lastName?.trim() || "",
      emailVerifiedAt: verifiedAt,
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        email: a.email.toLowerCase(),
        emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, excluded.email_verified_at)`,
      },
    })
    .returning();
  return row;
}

export function publicProfile(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    role: u.role,
    country: u.country,
    phone: u.phoneE164,
    timezone: u.timezone,
    expectedSalaryDay: u.expectedSalaryDay,
    kycStatus: u.kycStatus,
    kycTier: u.kycTier,
    emailVerified: !!u.emailVerifiedAt,
    createdAt: u.createdAt,
  };
}

export interface ActorContext {
  ip?: string | null;
  userAgent?: string | null;
}

export async function updateProfile(
  db: DbOrTx,
  user: UserRow,
  input: UpdateProfileInput,
  ctx: ActorContext = {},
): Promise<UserRow> {
  const country = input.country ?? user.country;
  const patch: Partial<typeof users.$inferInsert> = {};

  if (input.firstName !== undefined) patch.firstName = input.firstName;
  if (input.lastName !== undefined) patch.lastName = input.lastName;
  if (input.timezone !== undefined) patch.timezone = input.timezone;
  if (input.expectedSalaryDay !== undefined) patch.expectedSalaryDay = input.expectedSalaryDay;
  if (input.country !== undefined) patch.country = input.country;

  if (input.phone !== undefined) {
    if (!country) {
      throw new DomainError("VALIDATION", "Select your country first", { country: "Required" });
    }
    const e164 = toE164(input.phone, country);
    if (!e164)
      throw new DomainError("VALIDATION", "Invalid phone number", {
        phone: "Invalid for the selected country",
      });
    patch.phoneE164 = e164;
  } else if (input.country && user.phoneE164 && input.country !== user.country) {
    // Changing country invalidates a phone number that does not belong to it.
    if (!toE164(user.phoneE164, input.country)) patch.phoneE164 = null;
  }

  const changed = Object.keys(patch);
  if (!changed.length) return user;

  const [updated] = await db
    .update(users)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(users.id, user.id))
    .returning();

  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "profile.update",
    targetType: "user",
    targetId: user.id,
    metadata: { fields: changed.filter((f) => f !== "expectedSalaryDay") },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  if (input.expectedSalaryDay !== undefined && input.expectedSalaryDay !== user.expectedSalaryDay) {
    await writeAudit(db, {
      actorUserId: user.id,
      actorRole: "user",
      action: "profile.salary_day_update",
      targetType: "user",
      targetId: user.id,
      metadata: { from: user.expectedSalaryDay, to: input.expectedSalaryDay },
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }
  return updated;
}

// ---------------------------------------------------------------- onboarding checklist (FR-02)

export interface OnboardingStep {
  id:
    | "email"
    | "profile"
    | "kyc"
    | "salary_account"
    | "salary_day"
    | "wallet"
    | "beneficiary"
    | "rule";
  label: string;
  done: boolean;
  href: string;
}

export async function getOnboarding(db: DbOrTx, user: UserRow) {
  const [[w], [b], [r], [va]] = await Promise.all([
    db
      .select({ n: count() })
      .from(wallets)
      .where(and(eq(wallets.userId, user.id), isNull(wallets.archivedAt))),
    db
      .select({ n: count() })
      .from(beneficiaries)
      .where(and(eq(beneficiaries.userId, user.id), isNull(beneficiaries.archivedAt))),
    db
      .select({ n: count() })
      .from(splitRules)
      .where(and(eq(splitRules.userId, user.id), isNull(splitRules.deletedAt))),
    db
      .select({ status: virtualAccounts.status })
      .from(virtualAccounts)
      .where(eq(virtualAccounts.userId, user.id)),
  ]);

  const steps: OnboardingStep[] = [
    {
      id: "email",
      label: "Verify your email",
      done: !!user.emailVerifiedAt,
      href: "/verify-email",
    },
    {
      id: "profile",
      label: "Add your country and phone",
      done: !!(user.country && user.phoneE164),
      href: "/onboarding",
    },
    {
      id: "kyc",
      label: "Verify your identity (BVN or NIN)",
      done: user.kycStatus === "approved",
      href: "/onboarding/kyc",
    },
    {
      id: "salary_account",
      label: "Get your salary account",
      done: va?.status === "active",
      href: "/settings#salary-account",
    },
    {
      id: "salary_day",
      label: "Set your expected salary day",
      done: user.expectedSalaryDay != null,
      href: "/settings#salary-day",
    },
    {
      id: "wallet",
      label: "Create your first wallet",
      done: (w?.n ?? 0) > 0,
      href: "/destinations?tab=wallets",
    },
    {
      id: "beneficiary",
      label: "Add your first beneficiary",
      done: (b?.n ?? 0) > 0,
      href: "/destinations?tab=beneficiaries",
    },
    {
      id: "rule",
      label: "Create your first split rule",
      done: (r?.n ?? 0) > 0,
      href: "/split-rules/new",
    },
  ];
  const completed = steps.filter((s) => s.done).length;
  return { steps, completed, total: steps.length, done: completed === steps.length };
}
