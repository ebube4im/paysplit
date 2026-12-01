import { formatInTimeZone } from "date-fns-tz";
import { describe, expect, it } from "vitest";
import {
  cycleKeyFor,
  expectedDateInCycle,
  nextExpectedSalaryDate,
  previousCycleKey,
} from "./scheduler";

const lagos = (d: Date) => formatInTimeZone(d, "Africa/Lagos", "yyyy-MM-dd HH:mm");

describe("cycle keys", () => {
  it("uses the user's timezone, not UTC", () => {
    // 23:30 UTC on 31 Dec = 00:30 on 1 Jan in Lagos (UTC+1)
    const at = new Date("2026-12-31T23:30:00Z");
    expect(cycleKeyFor(at, "Africa/Lagos")).toBe("2027-01");
    expect(cycleKeyFor(at, "UTC")).toBe("2026-12");
  });
  it("previous cycle wraps the year", () => {
    expect(previousCycleKey("2027-01")).toBe("2026-12");
    expect(previousCycleKey("2026-07")).toBe("2026-06");
  });
});

describe("expected salary date (FR-08)", () => {
  it("clamps the 31st to the last day of February (non-leap and leap)", () => {
    expect(lagos(expectedDateInCycle("2026-02", 31))).toBe("2026-02-28 00:00");
    expect(lagos(expectedDateInCycle("2028-02", 31))).toBe("2028-02-29 00:00");
    expect(lagos(expectedDateInCycle("2026-04", 31))).toBe("2026-04-30 00:00");
    expect(lagos(expectedDateInCycle("2026-05", 31))).toBe("2026-05-31 00:00");
  });

  it("returns local midnight in the user's timezone", () => {
    const d = expectedDateInCycle("2026-12", 25, "Africa/Lagos");
    expect(d.toISOString()).toBe("2026-12-24T23:00:00.000Z");
  });

  it("next date: today counts, past dates roll to next month", () => {
    const now = new Date("2026-12-25T10:00:00Z"); // 25 Dec, 11:00 Lagos
    expect(lagos(nextExpectedSalaryDate(now, 25))).toBe("2026-12-25 00:00");
    expect(lagos(nextExpectedSalaryDate(now, 24))).toBe("2027-01-24 00:00");
    expect(lagos(nextExpectedSalaryDate(now, 28))).toBe("2026-12-28 00:00");
  });

  it("next date after Jan 31 with day 31 is Feb 28", () => {
    const now = new Date("2026-02-01T12:00:00Z");
    expect(lagos(nextExpectedSalaryDate(now, 31))).toBe("2026-02-28 00:00");
  });

  it("rejects invalid days", () => {
    expect(() => expectedDateInCycle("2026-01", 0)).toThrow(RangeError);
    expect(() => expectedDateInCycle("2026-01", 32)).toThrow(RangeError);
  });
});
