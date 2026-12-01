/**
 * Thin HTTP layer conventions (PLAN.md §8): route handlers parse with Zod, call a service, and
 * map results/errors here. Error shape: { error: { code, message, fields? } }.
 * Money (bigint) is serialised as a string.
 */
import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { DomainError } from "@/server/core/errors";
import { logger } from "@/server/logger";
import { RateLimitedError } from "@/server/security/rate-limit";

export function toJsonSafe<T>(data: T): unknown {
  return JSON.parse(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}

export function json(data: unknown, init: ResponseInit = {}) {
  return NextResponse.json(toJsonSafe(data), {
    ...init,
    headers: { "Cache-Control": "no-store", ...(init.headers ?? {}) },
  });
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  fields?: Record<string, string>,
  headers?: Record<string, string>,
) {
  return json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status, headers });
}

function zodFields(e: ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of e.issues) {
    const key = issue.path.join(".") || "_";
    fields[key] ??= issue.message;
  }
  return fields;
}

export async function parseBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new DomainError("VALIDATION", "Request body must be valid JSON");
  }
  const r = schema.safeParse(raw);
  if (!r.success)
    throw new DomainError("VALIDATION", "Please check the highlighted fields", zodFields(r.error));
  return r.data;
}

export function parseQuery<T>(req: Request, schema: ZodType<T>): T {
  const params = Object.fromEntries(new URL(req.url).searchParams.entries());
  const r = schema.safeParse(params);
  if (!r.success)
    throw new DomainError("VALIDATION", "Invalid query parameters", zodFields(r.error));
  return r.data;
}

/**
 * CSRF defence for cookie-authenticated mutations: JSON-only bodies + Origin must match.
 * Requests authenticated with a Bearer token are not cookie-driven, so they are exempt.
 */
export function assertSameOrigin(req: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  if (req.headers.get("authorization")?.startsWith("Bearer ")) return;
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const allowed = new Set<string>();
  if (host) {
    allowed.add(`https://${host}`);
    allowed.add(`http://${host}`);
  }
  if (process.env.APP_URL) allowed.add(new URL(process.env.APP_URL).origin);
  if (!origin || !allowed.has(origin)) {
    throw new DomainError("FORBIDDEN", "Cross-origin request blocked");
  }
  const ct = req.headers.get("content-type") ?? "";
  if (req.headers.get("content-length") !== "0" && ct && !ct.includes("application/json")) {
    throw new DomainError("VALIDATION", "Content-Type must be application/json");
  }
}

export function clientInfo(req: Request) {
  const fwd = req.headers.get("x-forwarded-for");
  const ip = (fwd?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "0.0.0.0").trim();
  const userAgent = (req.headers.get("user-agent") ?? "unknown").slice(0, 300);
  return { ip, userAgent };
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

/** Wrap a route handler: same-origin check for mutations + uniform error mapping. */
export function route<C = unknown>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      assertSameOrigin(req);
      return await fn(req, ctx);
    } catch (e) {
      if (e instanceof RateLimitedError) {
        return errorResponse(429, e.code, e.message, undefined, {
          "Retry-After": String(e.retryAfterSeconds),
        });
      }
      if (e instanceof DomainError) return errorResponse(e.httpStatus, e.code, e.message, e.fields);
      if (e instanceof ZodError)
        return errorResponse(422, "VALIDATION", "Invalid input", zodFields(e));
      logger.error(
        { err: (e as Error).message, path: new URL(req.url).pathname },
        "unhandled API error",
      );
      return errorResponse(500, "INTERNAL", "Something went wrong. Please try again.");
    }
  };
}
