import { z } from "zod";

/**
 * Environment validation (fail fast).
 *
 * - `serverEnv()` is parsed once, on first use, and throws a readable error listing every
 *   missing/invalid variable. Never import it from client components.
 * - Provider credentials (Paystack, Dojah, Brevo, Upstash, Sentry) are optional here so the
 *   app can boot before every sandbox account exists; each adapter calls `requireEnv()` for the
 *   keys it needs and reports "provider not configured" instead of crashing the whole app.
 * - Set SKIP_ENV_VALIDATION=1 for builds/CI that run without secrets.
 */

const optionalString = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

const serverSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  DATABASE_URL: z.string().url(),
  DIRECT_DATABASE_URL: optionalString,

  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  // Supabase "publishable" (sb_publishable_...) and "secret" (sb_secret_...) API keys.
  // The legacy anon / service_role JWT keys are accepted as fallbacks (see withLegacyKeys).
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  SUPABASE_SECRET_KEY: z.string().min(1),

  PAYSTACK_SECRET_KEY: optionalString,

  DOJAH_APP_ID: optionalString,
  DOJAH_SECRET_KEY: optionalString,
  DOJAH_BASE_URL: z.string().url().default("https://sandbox.dojah.io"),
  DOJAH_WEBHOOK_SECRET: optionalString,

  BREVO_SMTP_HOST: z.string().default("smtp-relay.brevo.com"),
  BREVO_SMTP_PORT: z.coerce.number().int().default(587),
  BREVO_SMTP_USER: optionalString,
  BREVO_SMTP_PASS: optionalString,
  EMAIL_FROM: optionalString,

  UPSTASH_REDIS_REST_URL: optionalString,
  UPSTASH_REDIS_REST_TOKEN: optionalString,

  PII_ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, "base64").length === 32, {
    message: "must be 32 bytes, base64-encoded (openssl rand -base64 32)",
  }),
  CRON_SECRET: z.string().min(16, "use at least 16 random characters"),

  SENTRY_DSN: optionalString,
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),

  APP_URL: z.string().url().default("http://localhost:3000"),
  ADMIN_SEED_EMAIL: optionalString,
});

export type ServerEnv = z.infer<typeof serverSchema>;

let cached: ServerEnv | undefined;

function withLegacyKeys(source: Record<string, string | undefined>) {
  return {
    ...source,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      source.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || source.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SECRET_KEY: source.SUPABASE_SECRET_KEY || source.SUPABASE_SERVICE_ROLE_KEY,
  };
}

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverSchema.safeParse(withLegacyKeys(source));
  if (!result.success) {
    const details = result.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment variables:\n${details}\nSee .env.example.`);
  }
  return result.data;
}

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  if (process.env.SKIP_ENV_VALIDATION === "1") {
    // Build/CI without secrets: return the raw values without validating.
    return process.env as unknown as ServerEnv;
  }
  cached = parseServerEnv(process.env);
  return cached;
}

/** Use inside adapters: returns the value or throws a typed "not configured" error. */
export class ProviderNotConfiguredError extends Error {
  constructor(public readonly keys: string[]) {
    super(`Provider not configured: missing ${keys.join(", ")}`);
    this.name = "ProviderNotConfiguredError";
  }
}

export function requireEnv<K extends keyof ServerEnv>(
  ...keys: K[]
): {
  [P in K]-?: NonNullable<ServerEnv[P]>;
} {
  const env = serverEnv();
  const missing = keys.filter((k) => env[k] === undefined || env[k] === "");
  if (missing.length) throw new ProviderNotConfiguredError(missing as string[]);
  return Object.fromEntries(keys.map((k) => [k, env[k]])) as {
    [P in K]-?: NonNullable<ServerEnv[P]>;
  };
}

/** Public (browser-safe) values only. Never add a secret here. */
export const publicEnv = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    "",
};
