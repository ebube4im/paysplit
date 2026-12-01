/**
 * Composition root: the only place that picks concrete adapters for the ports.
 * Swapping a provider (e.g. Paystack -> Flutterwave) is a change here, not in core.
 */
import { BrevoSmtpEmailProvider } from "@/server/adapters/brevo/smtp-email-provider";
import { logger } from "@/server/logger";
import type { EmailProvider } from "@/server/ports/EmailProvider";

let email: EmailProvider | null | undefined;

/** Returns null (and logs once) when email is not configured, so flows still work in dev. */
export function getEmailProvider(): EmailProvider | null {
  if (email !== undefined) return email;
  const { BREVO_SMTP_USER, BREVO_SMTP_PASS, EMAIL_FROM } = process.env;
  if (!BREVO_SMTP_USER || !BREVO_SMTP_PASS || !EMAIL_FROM) {
    logger.warn("email provider not configured; emails will be skipped");
    email = null;
    return email;
  }
  email = new BrevoSmtpEmailProvider({
    host: process.env.BREVO_SMTP_HOST ?? "smtp-relay.brevo.com",
    port: Number(process.env.BREVO_SMTP_PORT ?? 587),
    user: BREVO_SMTP_USER,
    pass: BREVO_SMTP_PASS,
    from: EMAIL_FROM,
  });
  return email;
}

export function appUrl(path = ""): string {
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path}`;
}
