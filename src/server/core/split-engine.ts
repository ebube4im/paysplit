/**
 * Split allocation engine — a PURE function (no DB, no provider, no clock).
 *
 * Rules (PLAN.md §4):
 *  - Percentage base = the original confirmed salary amount (does not shrink as rules are funded).
 *  - requested = fixed amount, or floor(base * bps / 10000).
 *  - Order: priority ascending (1 = highest), then createdAt ascending, then id (total order).
 *  - For each rule: if requested <= remaining -> allocate in full; otherwise skip
 *    ("insufficient funds") and CONTINUE with the next rule. Never partially fund.
 *  - Whatever is not allocated stays in the salary account (remainingKobo).
 */
import { MAX_BPS, MoneyError, type Kobo, percentOf } from "./money";

export type RuleMethod = "fixed" | "percentage";

export interface EngineRule {
  id: string;
  priority: number; // 1..10
  createdAt: Date;
  method: RuleMethod;
  amountKobo?: Kobo | null; // fixed
  percentBps?: number | null; // percentage
}

export interface EngineInput {
  baseKobo: Kobo; // percentage base (original salary amount)
  availableKobo: Kobo; // funds actually available to split right now
  rules: EngineRule[];
}

export type EngineAllocationStatus =
  "allocated" | "skipped_insufficient_funds" | "skipped_zero_amount";

export interface EngineAllocation {
  ruleId: string;
  order: number; // 0-based execution order
  requestedKobo: Kobo;
  allocatedKobo: Kobo; // either 0 (skipped) or exactly requestedKobo
  availableBeforeKobo: Kobo;
  status: EngineAllocationStatus;
}

export interface EngineResult {
  allocations: EngineAllocation[];
  totalAllocatedKobo: Kobo;
  remainingKobo: Kobo;
}

export function sortRules<T extends Pick<EngineRule, "id" | "priority" | "createdAt">>(
  rules: T[],
): T[] {
  return [...rules].sort(
    (a, b) =>
      a.priority - b.priority ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

export function requestedAmount(rule: EngineRule, baseKobo: Kobo): Kobo {
  if (rule.method === "fixed") {
    if (rule.amountKobo == null || rule.amountKobo <= 0n) {
      throw new MoneyError(`rule ${rule.id}: fixed amount must be > 0`);
    }
    return rule.amountKobo;
  }
  const bps = rule.percentBps;
  if (bps == null || !Number.isInteger(bps) || bps < 1 || bps > MAX_BPS) {
    throw new MoneyError(`rule ${rule.id}: percentage must be 1..${MAX_BPS} bps`);
  }
  return percentOf(baseKobo, bps);
}

export function computeAllocations(input: EngineInput): EngineResult {
  const { baseKobo, availableKobo } = input;
  if (baseKobo < 0n) throw new MoneyError("baseKobo must be >= 0");
  if (availableKobo < 0n) throw new MoneyError("availableKobo must be >= 0");

  let remaining = availableKobo;
  const allocations: EngineAllocation[] = sortRules(input.rules).map((rule, order) => {
    const requested = requestedAmount(rule, baseKobo);
    const availableBefore = remaining;
    let status: EngineAllocationStatus;
    let allocated = 0n;
    if (requested === 0n) {
      status = "skipped_zero_amount";
    } else if (requested <= remaining) {
      status = "allocated";
      allocated = requested;
      remaining -= requested;
    } else {
      status = "skipped_insufficient_funds";
    }
    return {
      ruleId: rule.id,
      order,
      requestedKobo: requested,
      allocatedKobo: allocated,
      availableBeforeKobo: availableBefore,
      status,
    };
  });

  return {
    allocations,
    totalAllocatedKobo: availableKobo - remaining,
    remainingKobo: remaining,
  };
}

/**
 * Sum of active percentage rules must not exceed 100% (rules with more are blocked from
 * activation). Fixed amounts are guarded at run time by skip-and-continue.
 */
export function totalPercentBps(rules: Pick<EngineRule, "method" | "percentBps">[]): number {
  return rules.reduce((s, r) => s + (r.method === "percentage" ? (r.percentBps ?? 0) : 0), 0);
}

/** Projected total requested for an expected salary — used to WARN (not block) on save. */
export function projectedRequestKobo(rules: EngineRule[], expectedSalaryKobo: Kobo): Kobo {
  return rules.reduce((s, r) => s + requestedAmount(r, expectedSalaryKobo), 0n);
}
