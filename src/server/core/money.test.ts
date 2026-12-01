import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MoneyError,
  bpsToPercentString,
  formatNaira,
  koboToDecimalString,
  maskTail,
  parseNaira,
  percentOf,
  percentToBps,
  toKobo,
} from "./money";

describe("toKobo", () => {
  it("accepts bigint, safe integers and integer strings", () => {
    expect(toKobo(5n)).toBe(5n);
    expect(toKobo(150)).toBe(150n);
    expect(toKobo(" 60000003 ")).toBe(60000003n);
    expect(toKobo("900719925474099100")).toBe(900719925474099100n); // beyond 2^53
  });
  it("rejects floats and junk", () => {
    expect(() => toKobo(1.5)).toThrow(MoneyError);
    expect(() => toKobo("1.5")).toThrow(MoneyError);
    expect(() => toKobo("1e3")).toThrow(MoneyError);
    expect(() => toKobo("")).toThrow(MoneyError);
  });
});

describe("parseNaira", () => {
  it.each([
    ["600000.03", 60000003n],
    ["600,000.03", 60000003n],
    ["₦1,500", 150000n],
    ["1500.5", 150050n],
    ["0.01", 1n],
    ["0", 0n],
  ])("%s -> %s kobo", (input, expected) => {
    expect(parseNaira(input)).toBe(expected);
  });
  it.each(["1.005", "-5", "abc", "1,50", "", "1.", ".5"])("rejects %s", (input) => {
    expect(() => parseNaira(input)).toThrow(MoneyError);
  });
});

describe("formatting", () => {
  it("formats kobo as NGN with exact decimals", () => {
    expect(koboToDecimalString(60000003n)).toBe("600000.03");
    expect(koboToDecimalString(-5n)).toBe("-0.05");
    expect(formatNaira(60000003n)).toMatch(/600,000\.03$/);
    expect(formatNaira(60000003n)).toContain("₦");
    expect(formatNaira(0n)).toMatch(/0\.00$/);
  });
  it("formats huge values without float precision loss", () => {
    expect(formatNaira(900719925474099199n)).toMatch(/9,007,199,254,740,991\.99$/);
  });
  it("masks identifiers keeping the last 4", () => {
    expect(maskTail("0123456789")).toBe("******6789");
    expect(maskTail("123")).toBe("123");
  });
});

describe("percentages (basis points)", () => {
  it.each([
    ["10", 1000],
    ["12.5", 1250],
    ["33.33", 3333],
    ["100", 10000],
    ["0.01", 1],
  ])("%s%% -> %d bps", (input, bps) => {
    expect(percentToBps(input)).toBe(bps);
    expect(bpsToPercentString(bps)).toBe(input);
  });
  it.each(["0", "100.01", "101", "-1", "12.345", "abc"])("rejects %s", (input) => {
    expect(() => percentToBps(input)).toThrow(MoneyError);
  });

  it("rounds DOWN to the kobo: ₦600,000.03 x 33.33%", () => {
    // 60000003 * 3333 = 199980009999; / 10000 = 19998000.9999 -> 19998000 kobo
    expect(percentOf(60000003n, 3333)).toBe(19998000n);
  });
  it("odd amounts never round up", () => {
    expect(percentOf(1n, 5000)).toBe(0n); // 0.5 kobo -> 0
    expect(percentOf(3n, 3333)).toBe(0n);
    expect(percentOf(10001n, 5000)).toBe(5000n);
  });
  it("100% of base is exactly base", () => {
    expect(percentOf(123456789n, 10000)).toBe(123456789n);
  });

  it("property: 0 <= percentOf(base, bps) <= base, and the floor error is < 1 kobo", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 15n }),
        fc.integer({ min: 0, max: 10000 }),
        (base, bps) => {
          const p = percentOf(base, bps);
          expect(p >= 0n && p <= base).toBe(true);
          // p*10000 <= base*bps < (p+1)*10000
          expect(p * 10000n <= base * BigInt(bps)).toBe(true);
          expect(base * BigInt(bps) < (p + 1n) * 10000n).toBe(true);
        },
      ),
    );
  });
});
