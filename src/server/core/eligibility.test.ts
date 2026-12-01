import { describe, expect, it } from "vitest";
import {
  type EligibilitySubject,
  type KycStatus,
  assertEligible,
  checkEligibility,
  checkTransferLimits,
} from "./eligibility";
import { DomainError } from "./errors";

const verified: EligibilitySubject = {
  emailVerified: true,
  kycStatus: "approved",
  kycTier: 1,
  closed: false,
};

describe("eligibility (FR-06)", () => {
  it("verified users can do everything", () => {
    for (const a of [
      "configure",
      "provision_account",
      "run_split",
      "disburse",
      "move_to_salary",
    ] as const) {
      expect(checkEligibility(verified, a).ok).toBe(true);
    }
  });

  const notApproved: KycStatus[] = [
    "not_started",
    "in_progress",
    "pending_review",
    "action_required",
    "rejected",
    "reverification_required",
  ];
  it.each(notApproved)("KYC %s: can configure but not move money", (kycStatus) => {
    const s = { ...verified, kycStatus };
    expect(checkEligibility(s, "configure").ok).toBe(true);
    for (const a of ["provision_account", "run_split", "disburse", "move_to_salary"] as const) {
      const r = checkEligibility(s, a);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe("KYC_REQUIRED");
    }
  });

  it("unverified email blocks everything", () => {
    const r = checkEligibility({ ...verified, emailVerified: false }, "configure");
    expect(r).toMatchObject({ ok: false, code: "EMAIL_NOT_VERIFIED" });
  });

  it("closed accounts are blocked first", () => {
    expect(checkEligibility({ ...verified, closed: true }, "configure")).toMatchObject({
      ok: false,
      code: "ACCOUNT_CLOSED",
    });
  });

  it("assertEligible throws a 403 DomainError", () => {
    try {
      assertEligible({ ...verified, kycStatus: "pending_review" }, "run_split");
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).httpStatus).toBe(403);
      expect((e as DomainError).code).toBe("KYC_REQUIRED");
    }
  });
});

describe("tier limits", () => {
  it("tier 0 cannot send anything", () => {
    expect(checkTransferLimits(0, 1n, 0n).ok).toBe(false);
  });
  it("tier 1: ₦1m per transfer, ₦5m per day", () => {
    expect(checkTransferLimits(1, 1_000_000_00n, 0n).ok).toBe(true);
    expect(checkTransferLimits(1, 1_000_000_01n, 0n).ok).toBe(false);
    expect(checkTransferLimits(1, 1_000_000_00n, 4_000_000_00n).ok).toBe(true);
    expect(checkTransferLimits(1, 1n, 5_000_000_00n).ok).toBe(false);
  });
});
