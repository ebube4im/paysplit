/**
 * Sentry `beforeSend` scrubber shared by client and server (PLAN.md §9).
 * Drops request bodies/cookies/auth headers and masks long digit runs (BVN, NIN,
 * account numbers, card-like numbers) in messages and breadcrumbs.
 */
const DIGIT_RUN = /\b\d{10,}\b/g;

export function maskDigits(text: string): string {
  return text.replace(DIGIT_RUN, (m) => `${"*".repeat(m.length - 4)}${m.slice(-4)}`);
}

// Loose structural type so this works with both @sentry/nextjs client & server events.
type ScrubbableEvent = {
  message?: string;
  request?: { data?: unknown; cookies?: unknown; headers?: Record<string, string> };
  user?: unknown;
  exception?: { values?: Array<{ value?: string }> };
  breadcrumbs?: Array<{ message?: string; data?: unknown }>;
};

export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  if (event.message) event.message = maskDigits(event.message);
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    if (event.request.headers) {
      for (const h of ["authorization", "cookie", "x-paystack-signature"]) {
        delete event.request.headers[h];
      }
    }
  }
  if (event.user) event.user = undefined;
  event.exception?.values?.forEach((v) => {
    if (v.value) v.value = maskDigits(v.value);
  });
  event.breadcrumbs?.forEach((b) => {
    if (b.message) b.message = maskDigits(b.message);
    delete b.data;
  });
  return event;
}
