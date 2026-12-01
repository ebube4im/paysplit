import pino from "pino";

/**
 * Structured logger with PII/secret redaction (PLAN.md §9).
 * Any field below is replaced with "[REDACTED]" wherever it appears (up to 2 levels deep
 * via wildcards). Never log full BVN/NIN/account numbers or credentials.
 */
export const REDACT_PATHS = [
  "password",
  "token",
  "accessToken",
  "refreshToken",
  "authorization",
  "cookie",
  "secret",
  "bvn",
  "nin",
  "idNumber",
  "accountNumber",
  "account_number",
  "phone",
  "email",
  "*.password",
  "*.token",
  "*.authorization",
  "*.cookie",
  "*.secret",
  "*.bvn",
  "*.nin",
  "*.idNumber",
  "*.accountNumber",
  "*.account_number",
  "*.phone",
  "*.email",
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-paystack-signature"]',
];

export function createLogger(level = process.env.LOG_LEVEL ?? "info") {
  return pino({
    level,
    base: { service: "paysplit" },
    redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

export const logger = createLogger();
