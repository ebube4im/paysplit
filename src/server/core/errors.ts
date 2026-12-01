/**
 * Domain errors carry a stable machine code and an HTTP status so route handlers can map them
 * to the API error shape `{ error: { code, message, fields? } }` without knowing domain details.
 */
export type DomainErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "VALIDATION"
  | "CONFLICT"
  | "KYC_REQUIRED"
  | "EMAIL_NOT_VERIFIED"
  | "ACCOUNT_CLOSED"
  | "LIMIT_EXCEEDED"
  | "RATE_LIMITED"
  | "UNAUTHENTICATED"
  | "NO_SALARY"
  | "NOTHING_TO_SPLIT"
  | "NO_ACTIVE_RULES"
  | "PROVIDER_UNAVAILABLE"
  | "INVALID_TRANSITION";

const HTTP: Record<DomainErrorCode, number> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  VALIDATION: 422,
  CONFLICT: 409,
  KYC_REQUIRED: 403,
  EMAIL_NOT_VERIFIED: 403,
  ACCOUNT_CLOSED: 403,
  LIMIT_EXCEEDED: 422,
  RATE_LIMITED: 429,
  UNAUTHENTICATED: 401,
  NO_SALARY: 409,
  NOTHING_TO_SPLIT: 409,
  NO_ACTIVE_RULES: 409,
  PROVIDER_UNAVAILABLE: 503,
  INVALID_TRANSITION: 409,
};

export class DomainError extends Error {
  readonly httpStatus: number;
  constructor(
    readonly code: DomainErrorCode,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "DomainError";
    this.httpStatus = HTTP[code];
  }
}

export const isDomainError = (e: unknown): e is DomainError => e instanceof DomainError;
