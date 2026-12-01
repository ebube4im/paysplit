/**
 * Eligibility (FR-06) — enforced in the backend for every restricted action, never only in UI.
 * Pure functions: callers load the user's state and pass it in.
 *
 * - Unverified users can CONFIGURE (wallets, beneficiaries, rules) but cannot move money.
 * - Verified users are subject to tier limits per transfer and per day.
 */
import { DomainError } from "./errors";
import type { Kobo } from "./money";

export type KycStatus =
  | "not_started"
  | "in_progress"
  | "pending_review"
  | "action_required"
  | "approved"
  | "rejected"
  | "reverification_required";

export type RestrictedAction =
  | "configure" // create/edit wallets, beneficiaries, rules
  | "provision_account" // dedicated virtual account
  | "run_split" // automatic or Run Now
  | "disburse" // send a beneficiary transfer
  | "move_to_salary"; // wallet -> salary account

export interface EligibilitySubject {
  emailVerified: boolean;
  kycStatus: KycStatus;
  kycTier: number;
  closed: boolean;
}

export type EligibilityResult =
  | { ok: true }
  | { ok: false; code: "EMAIL_NOT_VERIFIED" | "KYC_REQUIRED" | "ACCOUNT_CLOSED"; reason: string };

const KYC_REASON: Record<Exclude<KycStatus, "approved">, string> = {
  not_started: "Complete identity verification (BVN or NIN + liveness) to move money.",
  in_progress: "Finish your identity verification to move money.",
  pending_review: "Your verification is being reviewed. Money movement unlocks once approved.",
  action_required: "Your verification needs attention before you can move money.",
  rejected: "Your verification was not approved, so money movement is disabled.",
  reverification_required: "Please re-verify your identity to continue moving money.",
};

export function checkEligibility(
  s: EligibilitySubject,
  action: RestrictedAction,
): EligibilityResult {
  if (s.closed) return { ok: false, code: "ACCOUNT_CLOSED", reason: "This account is closed." };
  if (!s.emailVerified) {
    return { ok: false, code: "EMAIL_NOT_VERIFIED", reason: "Verify your email address first." };
  }
  if (action === "configure") return { ok: true };
  if (s.kycStatus !== "approved") {
    return { ok: false, code: "KYC_REQUIRED", reason: KYC_REASON[s.kycStatus] };
  }
  return { ok: true };
}

export function assertEligible(s: EligibilitySubject, action: RestrictedAction): void {
  const r = checkEligibility(s, action);
  if (!r.ok) throw new DomainError(r.code, r.reason);
}

// ---------------------------------------------------------------- tier limits (§9)
export interface TierLimits {
  perTransferKobo: Kobo;
  dailyKobo: Kobo;
}

/** Tier 0 = unverified (no disbursement). Tier 1 = BVN/NIN + liveness verified. */
export const TIER_LIMITS: Record<number, TierLimits> = {
  0: { perTransferKobo: 0n, dailyKobo: 0n },
  1: { perTransferKobo: 1_000_000_00n, dailyKobo: 5_000_000_00n }, // ₦1m / ₦5m
};

export function limitsForTier(tier: number): TierLimits {
  return TIER_LIMITS[tier] ?? TIER_LIMITS[0];
}

export type LimitCheck = { ok: true } | { ok: false; reason: string };

/** Would sending `amountKobo` now break the per-transfer or daily cap? */
export function checkTransferLimits(
  tier: number,
  amountKobo: Kobo,
  alreadySentTodayKobo: Kobo,
): LimitCheck {
  const l = limitsForTier(tier);
  if (amountKobo > l.perTransferKobo) {
    return { ok: false, reason: "Exceeds your per-transfer limit" };
  }
  if (alreadySentTodayKobo + amountKobo > l.dailyKobo) {
    return { ok: false, reason: "Exceeds your daily transfer limit" };
  }
  return { ok: true };
}
