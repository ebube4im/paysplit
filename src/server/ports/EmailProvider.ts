export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Used by providers that support it to avoid duplicate sends. */
  idempotencyKey?: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<{ id: string }>;
}
