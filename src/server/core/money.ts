/**
 * Money primitives. All amounts are integer kobo held in `bigint` (1 NGN = 100 kobo).
 * Percentages are integer basis points (1% = 100 bps, 12.5% = 1250 bps, 100% = 10_000 bps).
 * No floating point is used anywhere in this module.
 */

export type Kobo = bigint;

export const KOBO_PER_NAIRA = 100n;
export const BPS_DENOMINATOR = 10_000n;
export const MAX_BPS = 10_000;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

const INTEGER_RE = /^-?\d+$/;
const NAIRA_RE = /^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/;
const PERCENT_RE = /^\d{1,3}(\.\d{1,2})?$/;

/** Parse an integer kobo amount from a bigint, safe integer, or integer string (API wire format). */
export function toKobo(value: bigint | number | string): Kobo {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new MoneyError(`not an integer kobo amount: ${value}`);
    return BigInt(value);
  }
  const s = value.trim();
  if (!INTEGER_RE.test(s)) throw new MoneyError(`not an integer kobo amount: "${value}"`);
  return BigInt(s);
}

/** Parse a user-entered Naira string ("600,000.03", "1500", "1500.5") into kobo. */
export function parseNaira(input: string): Kobo {
  const s = input.trim().replace(/^₦/, "").trim();
  if (!NAIRA_RE.test(s)) throw new MoneyError(`invalid Naira amount: "${input}"`);
  const [whole, frac = ""] = s.replace(/,/g, "").split(".");
  return BigInt(whole) * KOBO_PER_NAIRA + BigInt(frac.padEnd(2, "0"));
}

/** Kobo -> plain decimal Naira string with exactly 2 decimals ("600000.03"). */
export function koboToDecimalString(k: Kobo): string {
  const neg = k < 0n;
  const abs = neg ? -k : k;
  const whole = abs / KOBO_PER_NAIRA;
  const frac = (abs % KOBO_PER_NAIRA).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

const ngn = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Display formatting, e.g. 60000003n -> "₦600,000.03". Formats from an exact decimal string. */
export function formatNaira(k: Kobo): string {
  // Intl accepts exact decimal strings, so no float conversion happens.
  return ngn.format(koboToDecimalString(k) as unknown as number);
}

/** Parse "12.5" (percent) into basis points (1250). Accepts up to 2 decimal places, 0 < p <= 100. */
export function percentToBps(input: string | number): number {
  const s = String(input).trim();
  if (!PERCENT_RE.test(s)) throw new MoneyError(`invalid percentage: "${input}"`);
  const [whole, frac = ""] = s.split(".");
  const bps = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (bps < 1 || bps > MAX_BPS)
    throw new MoneyError(`percentage must be > 0 and <= 100: "${input}"`);
  return bps;
}

/** 1250 -> "12.5" */
export function bpsToPercentString(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const frac = (bps % 100).toString().padStart(2, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/**
 * Percentage of a base amount, rounded DOWN to the nearest kobo (never exceeds the true value).
 * The sub-kobo remainder stays in the salary account.
 */
export function percentOf(baseKobo: Kobo, bps: number): Kobo {
  if (baseKobo < 0n) throw new MoneyError("base must be non-negative");
  if (!Number.isInteger(bps) || bps < 0 || bps > MAX_BPS) {
    throw new MoneyError(`bps must be an integer in [0, ${MAX_BPS}]`);
  }
  return (baseKobo * BigInt(bps)) / BPS_DENOMINATOR; // bigint division truncates == floor for >= 0
}

export function sumKobo(values: Iterable<Kobo>): Kobo {
  let total = 0n;
  for (const v of values) total += v;
  return total;
}

export function minKobo(a: Kobo, b: Kobo): Kobo {
  return a < b ? a : b;
}

/** Last 4 characters of an identifier for masked display, e.g. "******6789". */
export function maskTail(value: string, visible = 4): string {
  if (value.length <= visible) return value;
  return `${"*".repeat(value.length - visible)}${value.slice(-visible)}`;
}
