import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MoneyError } from "./money";
import {
  type EngineRule,
  computeAllocations,
  projectedRequestKobo,
  sortRules,
  totalPercentBps,
} from "./split-engine";

const t0 = new Date("2026-01-01T00:00:00Z");
const at = (mins: number) => new Date(t0.getTime() + mins * 60_000);

const fixed = (id: string, naira: number, priority: number, createdAt = t0): EngineRule => ({
  id,
  priority,
  createdAt,
  method: "fixed",
  amountKobo: BigInt(naira) * 100n,
});
const pct = (id: string, bps: number, priority: number, createdAt = t0): EngineRule => ({
  id,
  priority,
  createdAt,
  method: "percentage",
  percentBps: bps,
});

const SALARY = 500_000_00n; // ₦500,000

describe("computeAllocations", () => {
  it("fixed rules only", () => {
    const r = computeAllocations({
      baseKobo: SALARY,
      availableKobo: SALARY,
      rules: [fixed("rent", 150_000, 1), fixed("mum", 50_000, 2)],
    });
    expect(r.allocations.map((a) => [a.ruleId, a.allocatedKobo, a.status])).toEqual([
      ["rent", 150_000_00n, "allocated"],
      ["mum", 50_000_00n, "allocated"],
    ]);
    expect(r.remainingKobo).toBe(300_000_00n);
  });

  it("percentage rules use the ORIGINAL salary as base, not the shrinking remainder", () => {
    const r = computeAllocations({
      baseKobo: SALARY,
      availableKobo: SALARY,
      rules: [pct("save", 2000, 1), pct("invest", 1000, 2)],
    });
    expect(r.allocations[0].requestedKobo).toBe(100_000_00n); // 20% of 500k
    expect(r.allocations[1].requestedKobo).toBe(50_000_00n); // 10% of 500k (not of 400k)
    expect(r.remainingKobo).toBe(350_000_00n);
  });

  it("mixed fixed + percentage in priority order", () => {
    const r = computeAllocations({
      baseKobo: SALARY,
      availableKobo: SALARY,
      rules: [pct("save", 1000, 2), fixed("rent", 200_000, 1)],
    });
    expect(r.allocations.map((a) => a.ruleId)).toEqual(["rent", "save"]);
    expect(r.allocations[1].availableBeforeKobo).toBe(300_000_00n);
    expect(r.remainingKobo).toBe(250_000_00n);
  });

  it("ties on priority break by createdAt, then id", () => {
    const rules = [
      fixed("c", 1, 3, at(5)),
      fixed("b", 1, 3, at(1)),
      fixed("a", 1, 3, at(5)),
      fixed("z", 1, 1, at(9)),
    ];
    expect(sortRules(rules).map((r) => r.id)).toEqual(["z", "b", "a", "c"]);
  });

  it("exact fit allocates everything and leaves zero", () => {
    const r = computeAllocations({
      baseKobo: SALARY,
      availableKobo: SALARY,
      rules: [fixed("a", 300_000, 1), fixed("b", 200_000, 2)],
    });
    expect(r.remainingKobo).toBe(0n);
    expect(r.allocations.every((a) => a.status === "allocated")).toBe(true);
  });

  it("over-allocation: skips the rule that does not fit and CONTINUES (never partial)", () => {
    const r = computeAllocations({
      baseKobo: SALARY,
      availableKobo: SALARY,
      rules: [fixed("rent", 300_000, 1), fixed("car", 250_000, 2), fixed("mum", 100_000, 3)],
    });
    expect(r.allocations.map((a) => [a.ruleId, a.status, a.allocatedKobo])).toEqual([
      ["rent", "allocated", 300_000_00n],
      ["car", "skipped_insufficient_funds", 0n],
      ["mum", "allocated", 100_000_00n],
    ]);
    const car = r.allocations[1];
    expect(car.requestedKobo).toBe(250_000_00n);
    expect(car.availableBeforeKobo).toBe(200_000_00n);
    expect(r.remainingKobo).toBe(100_000_00n);
  });

  it("zero salary: everything is skipped, nothing allocated", () => {
    const r = computeAllocations({
      baseKobo: 0n,
      availableKobo: 0n,
      rules: [fixed("rent", 1, 1), pct("save", 1000, 2)],
    });
    expect(r.allocations.map((a) => a.status)).toEqual([
      "skipped_insufficient_funds",
      "skipped_zero_amount",
    ]);
    expect(r.totalAllocatedKobo).toBe(0n);
  });

  it("100% percentage rule takes the full salary", () => {
    const r = computeAllocations({
      baseKobo: SALARY,
      availableKobo: SALARY,
      rules: [pct("all", 10000, 1)],
    });
    expect(r.allocations[0].allocatedKobo).toBe(SALARY);
    expect(r.remainingKobo).toBe(0n);
  });

  it("rounds odd amounts down: ₦600,000.03 x 33.33%", () => {
    const r = computeAllocations({
      baseKobo: 60_000_003n,
      availableKobo: 60_000_003n,
      rules: [pct("a", 3333, 1), pct("b", 3333, 2), pct("c", 3334, 3)],
    });
    expect(r.allocations.map((a) => a.allocatedKobo)).toEqual([
      19_998_000n,
      19_998_000n,
      20_004_001n,
    ]);
    expect(r.remainingKobo).toBe(2n); // sub-kobo remainders stay in the salary account
  });

  it("available may be less than base (e.g. Run Now after partial use)", () => {
    const r = computeAllocations({
      baseKobo: SALARY,
      availableKobo: 60_000_00n,
      rules: [pct("save", 1000, 1), pct("invest", 1000, 2)],
    });
    expect(r.allocations.map((a) => a.status)).toEqual(["allocated", "skipped_insufficient_funds"]);
  });

  it("no rules: nothing allocated", () => {
    const r = computeAllocations({ baseKobo: SALARY, availableKobo: SALARY, rules: [] });
    expect(r.allocations).toEqual([]);
    expect(r.remainingKobo).toBe(SALARY);
  });

  it("rejects invalid rules and negative inputs", () => {
    expect(() =>
      computeAllocations({ baseKobo: SALARY, availableKobo: SALARY, rules: [fixed("x", 0, 1)] }),
    ).toThrow(MoneyError);
    expect(() =>
      computeAllocations({ baseKobo: SALARY, availableKobo: SALARY, rules: [pct("x", 10001, 1)] }),
    ).toThrow(MoneyError);
    expect(() => computeAllocations({ baseKobo: -1n, availableKobo: 0n, rules: [] })).toThrow(
      MoneyError,
    );
    expect(() => computeAllocations({ baseKobo: 0n, availableKobo: -1n, rules: [] })).toThrow(
      MoneyError,
    );
  });

  it("helpers: total percentage and projected request", () => {
    const rules = [pct("a", 6000, 1), pct("b", 5000, 2), fixed("c", 10, 3)];
    expect(totalPercentBps(rules)).toBe(11000);
    expect(projectedRequestKobo(rules, 100_00n)).toBe(60_00n + 50_00n + 10_00n);
  });
});

// ---------- property-based invariants (PLAN.md §4.10) ----------

const ruleArb = fc
  .record({
    id: fc.uuid(),
    priority: fc.integer({ min: 1, max: 10 }),
    createdAtMs: fc.integer({ min: 0, max: 10_000_000 }),
    fixed: fc.boolean(),
    amountKobo: fc.bigInt({ min: 1n, max: 10n ** 12n }),
    percentBps: fc.integer({ min: 1, max: 10_000 }),
  })
  .map((r): EngineRule => ({
    id: r.id,
    priority: r.priority,
    createdAt: new Date(r.createdAtMs),
    method: r.fixed ? "fixed" : "percentage",
    amountKobo: r.fixed ? r.amountKobo : null,
    percentBps: r.fixed ? null : r.percentBps,
  }));

const inputArb = fc.record({
  baseKobo: fc.bigInt({ min: 0n, max: 10n ** 13n }),
  availableKobo: fc.bigInt({ min: 0n, max: 10n ** 13n }),
  rules: fc.uniqueArray(ruleArb, { selector: (r) => r.id, maxLength: 15 }),
});

describe("split engine invariants (fast-check)", () => {
  it("Σallocated <= available and allocated + remaining = available", () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const r = computeAllocations(input);
        const sum = r.allocations.reduce((s, a) => s + a.allocatedKobo, 0n);
        expect(sum).toBe(r.totalAllocatedKobo);
        expect(sum <= input.availableKobo).toBe(true);
        expect(sum + r.remainingKobo).toBe(input.availableKobo);
        expect(r.remainingKobo >= 0n).toBe(true);
      }),
    );
  });

  it("every allocation is either 0 (skipped) or exactly the requested amount", () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        for (const a of computeAllocations(input).allocations) {
          if (a.status === "allocated") expect(a.allocatedKobo).toBe(a.requestedKobo);
          else expect(a.allocatedKobo).toBe(0n);
        }
      }),
    );
  });

  it("a rule is skipped for funds only when it truly did not fit", () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        for (const a of computeAllocations(input).allocations) {
          if (a.status === "skipped_insufficient_funds") {
            expect(a.requestedKobo > a.availableBeforeKobo).toBe(true);
          }
          if (a.status === "allocated") {
            expect(a.requestedKobo <= a.availableBeforeKobo).toBe(true);
          }
        }
      }),
    );
  });

  it("deterministic: identical input (in any order) gives identical output", () => {
    fc.assert(
      fc.property(inputArb, fc.integer(), (input, seed) => {
        const shuffled = [...input.rules].sort(
          (a, b) => ((a.id.charCodeAt(0) * seed) % 7) - ((b.id.charCodeAt(0) * seed) % 7),
        );
        expect(computeAllocations({ ...input, rules: shuffled })).toEqual(
          computeAllocations(input),
        );
      }),
    );
  });

  it("processes rules in non-decreasing priority order", () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const byId = new Map(input.rules.map((r) => [r.id, r]));
        const prios = computeAllocations(input).allocations.map(
          (a) => byId.get(a.ruleId)!.priority,
        );
        expect(prios).toEqual([...prios].sort((x, y) => x - y));
      }),
    );
  });
});
