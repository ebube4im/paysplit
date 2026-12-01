import { describe, expect, it } from "vitest";
import {
  type TransferStatus,
  backoffMs,
  canTransition,
  deriveExecutionStatus,
  displayTransferStatus,
} from "./transfers";

describe("transfer status machine", () => {
  const all: TransferStatus[] = ["pending", "unknown", "retrying", "success", "failed", "reversed"];

  it("never regresses from success to pending/unknown/failed", () => {
    for (const to of ["pending", "unknown", "retrying", "failed"] as const) {
      expect(canTransition("success", to)).toBe(false);
    }
    expect(canTransition("success", "reversed")).toBe(true);
  });

  it("failed and reversed are terminal", () => {
    for (const to of all) {
      expect(canTransition("failed", to)).toBe(false);
      expect(canTransition("reversed", to)).toBe(false);
    }
  });

  it("in-flight states can resolve to any outcome", () => {
    for (const from of ["pending", "unknown", "retrying"] as const) {
      for (const to of ["success", "failed", "reversed"] as const)
        expect(canTransition(from, to)).toBe(true);
    }
  });

  it("unknown is displayed as Pending", () => {
    expect(displayTransferStatus("unknown")).toBe("Pending");
    expect(displayTransferStatus("retrying")).toBe("Pending");
  });

  it("exponential backoff", () => {
    expect([1, 2, 3].map(backoffMs)).toEqual([60_000, 120_000, 240_000]);
  });
});

describe("execution status (§4.9)", () => {
  it.each([
    [["success", "success"], "successful"],
    [["success", "skipped_insufficient_funds"], "partially_completed"],
    [["success", "failed"], "partially_completed"],
    [["failed", "skipped_ineligible"], "failed"],
    [["success", "pending"], "pending"],
    [[], "failed"],
  ] as const)("%j -> %s", (statuses, expected) => {
    expect(deriveExecutionStatus([...statuses])).toBe(expected);
  });
});
