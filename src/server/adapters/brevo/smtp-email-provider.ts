import nodemailer, { type Transporter } from "nodemailer";
import type { EmailMessage, EmailProvider } from "@/server/ports/EmailProvider";

export interface BrevoSmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string; // "PaySplit <verified-sender@example.com>"
}

/** Brevo transactional email over SMTP (free tier: 300/day, any recipient once the sender is verified). */
export class BrevoSmtpEmailProvider implements EmailProvider {
  readonly name = "brevo-smtp";
  private readonly transport: Transporter;

  constructor(private readonly config: BrevoSmtpConfig) {
    this.transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.port === 465,
      auth: { user: config.user, pass: config.pass },
      connectionTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }

  async send(message: EmailMessage) {
    const info = await this.transport.sendMail({
      from: this.config.from,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      headers: message.idempotencyKey ? { "X-PaySplit-Key": message.idempotencyKey } : undefined,
    });
    return { id: info.messageId };
  }
}
