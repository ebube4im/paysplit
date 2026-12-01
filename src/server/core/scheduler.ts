/**
 * Calendar helpers for pay cycles (PLAN.md §6). Pure and timezone-aware.
 *
 * - A "cycle" is a calendar month in the user's timezone: cycleKey = "YYYY-MM".
 * - The expected salary day (1–31) is clamped to the last day of short months (31 -> Feb 28/29).
 * - The expected date NEVER triggers a split (FR-08): only a confirmed pay-in does.
 */
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

export const DEFAULT_TZ = "Africa/Lagos";

export function cycleKeyFor(at: Date, timeZone = DEFAULT_TZ): string {
  return formatInTimeZone(at, timeZone, "yyyy-MM");
}

export function previousCycleKey(cycleKey: string): string {
  const [y, m] = cycleKey.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** The expected salary date for the given cycle, as the start of that local day (a UTC instant). */
export function expectedDateInCycle(
  cycleKey: string,
  salaryDay: number,
  timeZone = DEFAULT_TZ,
): Date {
  if (!Number.isInteger(salaryDay) || salaryDay < 1 || salaryDay > 31) {
    throw new RangeError("salary day must be 1..31");
  }
  const [y, m] = cycleKey.split("-").map(Number);
  const day = Math.min(salaryDay, daysInMonth(y, m));
  const local = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}T00:00:00`;
  return fromZonedTime(local, timeZone);
}

/**
 * Next expected salary date on or after `now` (local-day granularity): this month's date if it
 * has not passed yet (today counts), otherwise next month's.
 */
export function nextExpectedSalaryDate(now: Date, salaryDay: number, timeZone = DEFAULT_TZ): Date {
  const thisCycle = cycleKeyFor(now, timeZone);
  const candidate = expectedDateInCycle(thisCycle, salaryDay, timeZone);
  const today = formatInTimeZone(now, timeZone, "yyyy-MM-dd");
  const candidateDay = formatInTimeZone(candidate, timeZone, "yyyy-MM-dd");
  if (candidateDay >= today) return candidate;
  const [y, m] = thisCycle.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return expectedDateInCycle(next, salaryDay, timeZone);
}
