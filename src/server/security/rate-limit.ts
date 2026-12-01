import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { DomainError } from "@/server/core/errors";

/**
 * Rate limits for auth and sensitive endpoints (PLAN.md §9).
 * Uses Upstash Redis (shared across serverless instances) when configured; otherwise an
 * in-memory sliding window (local dev / tests only — not shared between instances).
 */
export type LimitName =
  | "sign_in"
  | "sign_up"
  | "resend_verification"
  | "password_reset"
  | "kyc_submit"
  | "account_resolve"
  | "run_now"
  | "transfer"
  | "admin_login"
  | "profile_update";

type Window = `${number} ${"s" | "m" | "h"}`;
export const LIMITS: Record<LimitName, { tokens: number; window: Window }> = {
  sign_in: { tokens: 5, window: "1 m" },
  sign_up: { tokens: 5, window: "10 m" },
  resend_verification: { tokens: 3, window: "10 m" },
  password_reset: { tokens: 3, window: "10 m" },
  kyc_submit: { tokens: 5, window: "10 m" },
  account_resolve: { tokens: 20, window: "1 m" },
  run_now: { tokens: 5, window: "1 m" },
  transfer: { tokens: 10, window: "1 m" },
  admin_login: { tokens: 5, window: "5 m" },
  profile_update: { tokens: 20, window: "1 m" },
};

function windowMs(w: Window): number {
  const [n, unit] = w.split(" ");
  return Number(n) * (unit === "s" ? 1_000 : unit === "m" ? 60_000 : 3_600_000);
}

export interface LimitResult {
  success: boolean;
  remaining: number;
  reset: number; // epoch ms
}

export interface RateLimiter {
  limit(name: LimitName, key: string): Promise<LimitResult>;
}

export class MemoryRateLimiter implements RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private readonly now: () => number = Date.now) {}
  async limit(name: LimitName, key: string): Promise<LimitResult> {
    const { tokens, window } = LIMITS[name];
    const span = windowMs(window);
    const t = this.now();
    const k = `${name}:${key}`;
    const recent = (this.hits.get(k) ?? []).filter((h) => h > t - span);
    const success = recent.length < tokens;
    if (success) recent.push(t);
    this.hits.set(k, recent);
    return {
      success,
      remaining: Math.max(0, tokens - recent.length),
      reset: (recent[0] ?? t) + span,
    };
  }
}

class UpstashRateLimiter implements RateLimiter {
  private readonly limiters = new Map<LimitName, Ratelimit>();
  constructor(private readonly redis: Redis) {}
  async limit(name: LimitName, key: string): Promise<LimitResult> {
    let rl = this.limiters.get(name);
    if (!rl) {
      rl = new Ratelimit({
        redis: this.redis,
        limiter: Ratelimit.slidingWindow(LIMITS[name].tokens, LIMITS[name].window),
        prefix: `paysplit:rl:${name}`,
        analytics: false,
      });
      this.limiters.set(name, rl);
    }
    const r = await rl.limit(key);
    return { success: r.success, remaining: r.remaining, reset: r.reset };
  }
}

let instance: RateLimiter | undefined;
export function getRateLimiter(): RateLimiter {
  if (!instance) {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    instance =
      url && token ? new UpstashRateLimiter(new Redis({ url, token })) : new MemoryRateLimiter();
  }
  return instance;
}

export class RateLimitedError extends DomainError {
  constructor(readonly retryAfterSeconds: number) {
    super("RATE_LIMITED", "Too many attempts. Please wait a moment and try again.");
  }
}

/** Throws RateLimitedError (HTTP 429) when over the limit. Fails open if Redis is unreachable. */
export async function enforceRateLimit(name: LimitName, key: string, limiter = getRateLimiter()) {
  let r: LimitResult;
  try {
    r = await limiter.limit(name, key);
  } catch {
    return; // availability over strictness: Supabase Auth has its own limits behind us
  }
  if (!r.success) throw new RateLimitedError(Math.max(1, Math.ceil((r.reset - Date.now()) / 1000)));
}
