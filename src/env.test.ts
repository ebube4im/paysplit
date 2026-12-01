import { describe, expect, it } from "vitest";
import { parseServerEnv } from "./env";

const valid = {
  DATABASE_URL: "postgresql://u:p@localhost:6543/postgres",
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  SUPABASE_SECRET_KEY: "sb_secret_x",
  PII_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  CRON_SECRET: "0123456789abcdef",
};

describe("parseServerEnv", () => {
  it("accepts a minimal valid environment and applies defaults", () => {
    const env = parseServerEnv(valid);
    expect(env.DOJAH_BASE_URL).toBe("https://sandbox.dojah.io");
    expect(env.APP_URL).toBe("http://localhost:3000");
    expect(env.PAYSTACK_SECRET_KEY).toBeUndefined();
  });

  it("treats empty optional strings as unset", () => {
    expect(
      parseServerEnv({ ...valid, PAYSTACK_SECRET_KEY: "" }).PAYSTACK_SECRET_KEY,
    ).toBeUndefined();
  });

  it("fails fast listing every missing required variable", () => {
    expect(() => parseServerEnv({})).toThrowError(/DATABASE_URL[\s\S]*CRON_SECRET/);
  });

  it("accepts legacy anon / service_role key names as fallbacks", () => {
    const rest: Record<string, string> = { ...valid };
    delete rest.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete rest.SUPABASE_SECRET_KEY;
    const env = parseServerEnv({
      ...rest,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
    });
    expect(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBe("anon");
    expect(env.SUPABASE_SECRET_KEY).toBe("service");
  });

  it("rejects a PII key that is not 32 bytes", () => {
    expect(() =>
      parseServerEnv({ ...valid, PII_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") }),
    ).toThrowError(/PII_ENCRYPTION_KEY/);
  });

  it("never leaks secret values in the error message", () => {
    try {
      parseServerEnv({ ...valid, CRON_SECRET: "short-secret" });
    } catch (e) {
      expect((e as Error).message).not.toContain("short-secret");
    }
  });
});
