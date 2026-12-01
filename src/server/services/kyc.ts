/**
 * KYC flow (FR-04, FR-05): BVN or NIN lookup -> liveness selfie -> approved.
 * Overall status is "approved" only when identity AND liveness pass. On approval the user moves
 * to tier 1 and their salary account is provisioned. ID numbers are stored encrypted + hashed +
 * last4 only; they are never logged or returned.
 */
import { and, desc, eq, ne } from "drizzle-orm";
import { DomainError } from "@/server/core/errors";
import { notify } from "@/server/core/notifications";
import type { Db } from "@/server/db";
import { kycVerifications, users } from "@/server/db/schema";
import { renderEmail } from "@/server/email/templates";
import { logger } from "@/server/logger";
import type { EmailProvider } from "@/server/ports/EmailProvider";
import type { PaymentProvider } from "@/server/ports/PaymentProvider";
import type { IdMethod, VerificationProvider } from "@/server/ports/VerificationProvider";
import { writeAudit } from "@/server/security/audit";
import { hashPii, protectPii } from "@/server/security/crypto";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { provisionSalaryAccount } from "@/server/services/salary-account";
import type { UserRow } from "@/server/services/users";

const norm = (s?: string | null) => (s ?? "").toLowerCase().replace(/[^a-z]/g, "");

/** Name match: both first and last name must appear (order-insensitive) in the record. */
export function namesMatch(
  profile: { firstName: string; lastName: string },
  record: { firstName?: string; lastName?: string },
) {
  const rec = [norm(record.firstName), norm(record.lastName)];
  return rec.includes(norm(profile.firstName)) && rec.includes(norm(profile.lastName));
}

export async function getKycStatus(db: Db, user: UserRow) {
  const [latest] = await db
    .select()
    .from(kycVerifications)
    .where(eq(kycVerifications.userId, user.id))
    .orderBy(desc(kycVerifications.createdAt))
    .limit(1);
  return {
    status: user.kycStatus,
    tier: user.kycTier,
    method: latest?.method ?? null,
    idNumberLast4: latest?.idNumberLast4 ?? null,
    identityStatus: latest?.identityStatus ?? "not_started",
    livenessStatus: latest?.livenessStatus ?? "not_started",
    failureReason: latest?.failureReason ?? null,
  };
}

async function setUserKyc(db: Db, userId: string, status: UserRow["kycStatus"], tier?: number) {
  await db
    .update(users)
    .set({
      kycStatus: status,
      ...(tier !== undefined ? { kycTier: tier } : {}),
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
}

export async function submitIdentity(
  db: Db,
  provider: VerificationProvider,
  user: UserRow,
  input: { method: IdMethod; idNumber: string },
  ctx: { ip?: string; userAgent?: string } = {},
) {
  await enforceRateLimit("kyc_submit", user.id);
  if (user.kycStatus === "approved") throw new DomainError("CONFLICT", "You're already verified.");
  if (!user.country || !user.phoneE164) {
    throw new DomainError("VALIDATION", "Add your country and phone number first.");
  }
  const idHash = hashPii(`${input.method}:${input.idNumber}`);
  const [usedElsewhere] = await db
    .select({ id: kycVerifications.id })
    .from(kycVerifications)
    .innerJoin(users, eq(users.id, kycVerifications.userId))
    .where(
      and(
        eq(kycVerifications.idNumberHash, idHash),
        ne(kycVerifications.userId, user.id),
        eq(users.kycStatus, "approved"),
      ),
    );

  const lookup = await provider.lookupIdentity(input.method, input.idNumber);
  const pii = protectPii(input.idNumber);
  let identityStatus: "passed" | "failed" = "failed";
  let failureReason: string | null = null;
  // The sandbox has a single shared test BVN and NIN, so one-identity-per-account is only
  // enforced in live mode (same rule as the name match below).
  if (usedElsewhere && !provider.sandbox) {
    failureReason = "This ID is already linked to another PaySplit account.";
  } else if (!lookup.found) {
    failureReason = lookup.failureReason ?? "We could not verify that number.";
  } else if (!provider.sandbox && !namesMatch(user, lookup)) {
    // Sandbox test identities return fixed names, so the name check only applies in live mode.
    failureReason = "The name on this record doesn't match your profile.";
  } else {
    identityStatus = "passed";
  }
  const overall = identityStatus === "passed" ? "in_progress" : "action_required";
  const [row] = await db
    .insert(kycVerifications)
    .values({
      userId: user.id,
      provider: provider.name,
      method: input.method,
      idNumberEncrypted: pii.encrypted,
      idNumberLast4: pii.last4,
      idNumberHash: idHash,
      identityStatus,
      livenessStatus: "not_started",
      overallStatus: overall,
      providerReference: lookup.providerReference,
      failureReason,
    })
    .returning();
  await setUserKyc(db, user.id, overall);
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "kyc.identity_submitted",
    targetType: "kyc_verification",
    targetId: row.id,
    metadata: { method: input.method, result: identityStatus, sandbox: provider.sandbox },
    ...ctx,
  });
  return getKycStatus(db, { ...user, kycStatus: overall });
}

export async function submitLiveness(
  deps: {
    db: Db;
    provider: VerificationProvider;
    payments: PaymentProvider | null;
    email: EmailProvider | null;
    appUrl: string;
  },
  user: UserRow,
  imageBase64: string,
  ctx: { ip?: string; userAgent?: string } = {},
) {
  const { db } = deps;
  await enforceRateLimit("kyc_submit", user.id);
  const [latest] = await db
    .select()
    .from(kycVerifications)
    .where(eq(kycVerifications.userId, user.id))
    .orderBy(desc(kycVerifications.createdAt))
    .limit(1);
  if (!latest || latest.identityStatus !== "passed") {
    throw new DomainError("VALIDATION", "Verify your BVN or NIN first.");
  }
  if (latest.overallStatus === "approved") return getKycStatus(db, user);

  const r = await deps.provider.checkLiveness(imageBase64);
  const approved = r.status === "passed";
  await db
    .update(kycVerifications)
    .set({
      livenessStatus: r.status,
      overallStatus: approved ? "approved" : "action_required",
      failureReason: approved ? null : (r.failureReason ?? "Liveness check failed"),
      tier: approved ? 1 : 0,
      completedAt: approved ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(kycVerifications.id, latest.id));
  await setUserKyc(db, user.id, approved ? "approved" : "action_required", approved ? 1 : 0);
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: approved ? "kyc.approved" : "kyc.liveness_failed",
    targetType: "kyc_verification",
    targetId: latest.id,
    metadata: { score: r.score },
    ...ctx,
  });

  await notify(db, deps.email, {
    userId: user.id,
    type: approved ? "kyc.approved" : "kyc.action_required",
    title: approved ? "You're verified" : "Verification needs attention",
    body: approved
      ? "Your identity is verified. Your salary account is being set up."
      : (r.failureReason ?? "Please retake your selfie."),
    link: approved ? "/dashboard" : "/onboarding/kyc",
    dedupeKey: `kyc:${latest.id}:${approved ? "approved" : `liveness_failed:${Date.now()}`}`,
    email: renderEmail({
      subject: approved
        ? "Your PaySplit verification is approved"
        : "Your PaySplit verification needs attention",
      heading: approved ? "Verification approved" : "Verification needs attention",
      paragraphs: [
        approved
          ? "Your identity has been verified. You can now receive your salary into PaySplit and split it automatically."
          : (r.failureReason ?? "We couldn't complete your liveness check."),
      ],
      cta: {
        label: approved ? "Open PaySplit" : "Try again",
        url: `${deps.appUrl}${approved ? "/dashboard" : "/onboarding/kyc"}`,
      },
    }),
  });

  if (approved && deps.payments) {
    const [fresh] = await db.select().from(users).where(eq(users.id, user.id));
    try {
      await provisionSalaryAccount(db, deps.payments, fresh);
    } catch (e) {
      logger.error(
        { err: (e as Error).message },
        "kyc: salary account provisioning after approval failed",
      );
    }
  }
  const [fresh] = await db.select().from(users).where(eq(users.id, user.id));
  return getKycStatus(db, fresh);
}
