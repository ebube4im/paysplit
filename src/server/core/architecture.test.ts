import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Ports & adapters rule (PLAN.md §16.2, Scope App. B): `server/core` is vendor-independent.
 * It may depend on ports (interfaces), the DB layer and shared utilities, but never on an
 * adapter or a provider SDK.
 */
const CORE_DIR = path.resolve(__dirname);
const FORBIDDEN = [
  /@\/server\/adapters/,
  /\.\.\/adapters/,
  /paystack/i,
  /flutterwave/i,
  /dojah/i,
  /brevo/i,
  /nodemailer/,
  /@upstash/,
  /@supabase/,
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sourceFiles(path.join(dir, e.name))
      : /\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name)
        ? [path.join(dir, e.name)]
        : [],
  );
}

describe("architecture", () => {
  it("core never imports adapters or provider SDKs", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(CORE_DIR)) {
      const imports =
        readFileSync(file, "utf8").match(/^\s*import[^;]*?from\s+["'][^"']+["']/gm) ?? [];
      for (const imp of imports) {
        if (FORBIDDEN.some((re) => re.test(imp)))
          offenders.push(`${path.basename(file)}: ${imp.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
