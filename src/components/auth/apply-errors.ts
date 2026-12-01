import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { ApiError } from "@/lib/api-client";

/** Copy server-side field errors onto the form; returns the message for a form-level alert. */
export function applyApiError<T extends FieldValues>(
  e: unknown,
  setError: UseFormSetError<T>,
): string {
  if (e instanceof ApiError) {
    if (e.fields) {
      for (const [field, message] of Object.entries(e.fields)) {
        setError(field as Path<T>, { type: "server", message });
      }
    }
    if (e.code === "RATE_LIMITED" && e.retryAfter) {
      return `${e.message} (try again in ${e.retryAfter}s)`;
    }
    return e.message;
  }
  return "Something went wrong. Please try again.";
}
