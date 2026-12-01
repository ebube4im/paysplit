import { logger } from "@/server/logger";

export type CheckStatus = "ok" | "error" | "not_configured";

export interface HealthReport {
  status: "ok" | "degraded" | "down";
  version: string;
  time: string;
  checks: Record<string, { status: CheckStatus; latencyMs?: number; message?: string }>;
}

type Check = () => Promise<void>;

const configured = (...keys: string[]) => keys.every((k) => !!process.env[k]);

async function timed(fn: Check) {
  const start = performance.now();
  await fn();
  return Math.round(performance.now() - start);
}

/**
 * Health = database reachable (critical) + which providers are configured (informational).
 * Never returns secrets or connection strings.
 */
export async function runHealthChecks(deps: { database?: Check } = {}): Promise<HealthReport> {
  const checks: HealthReport["checks"] = {};

  const dbCheck: Check | undefined =
    deps.database ??
    (configured("DATABASE_URL")
      ? async () => {
          const { sql } = await import("@/server/db");
          await sql()`select 1`;
        }
      : undefined);

  if (!dbCheck) {
    checks.database = { status: "not_configured" };
  } else {
    try {
      checks.database = { status: "ok", latencyMs: await timed(dbCheck) };
    } catch (err) {
      // Log only the error code: driver messages can contain connection strings.
      logger.error(
        { code: (err as { code?: string }).code ?? "unknown" },
        "health: database check failed",
      );
      checks.database = { status: "error", message: "database unreachable" };
    }
  }

  const providers: Record<string, string[]> = {
    supabase_auth: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"],
    paystack: ["PAYSTACK_SECRET_KEY"],
    dojah: ["DOJAH_APP_ID", "DOJAH_SECRET_KEY"],
    email: ["BREVO_SMTP_USER", "BREVO_SMTP_PASS"],
    rate_limit: ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
    sentry: ["SENTRY_DSN"],
  };
  for (const [name, keys] of Object.entries(providers)) {
    checks[name] = { status: configured(...keys) ? "ok" : "not_configured" };
  }

  const status: HealthReport["status"] =
    checks.database.status === "error"
      ? "down"
      : Object.values(checks).some((c) => c.status !== "ok")
        ? "degraded"
        : "ok";

  return {
    status,
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "dev",
    time: new Date().toISOString(),
    checks,
  };
}
