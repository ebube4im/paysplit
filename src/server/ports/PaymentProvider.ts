/**
 * Payment provider port (PLAN.md §2, Scope App. B). Core code depends only on this interface;
 * adapters (Paystack, Flutterwave, test fakes) implement it. Amounts are always integer kobo.
 */
import type { Kobo } from "@/server/core/money";

export interface ProviderCustomer {
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
}

export interface VirtualAccountResult {
  status: "pending" | "active" | "failed";
  customerCode: string;
  accountNumber?: string;
  accountName?: string;
  bankName?: string;
  raw?: Record<string, unknown>; // non-PII metadata only
}

export interface Bank {
  code: string;
  name: string;
}

export interface ResolvedAccount {
  accountNumber: string;
  accountName: string;
  bankCode: string;
}

export interface RecipientInput {
  name: string;
  accountNumber: string;
  bankCode: string;
}

export interface TransferRequest {
  reference: string; // our idempotency key; the provider dedupes on it
  amountKobo: Kobo;
  recipientCode: string;
  reason?: string;
}

/** Normalised provider-side transfer status. "not_found" = the provider has no such reference. */
export type ProviderTransferStatus = "pending" | "success" | "failed" | "reversed" | "not_found";

export interface TransferResult {
  status: ProviderTransferStatus;
  providerTransferCode?: string;
  failureReason?: string;
}

export interface ProviderTransaction {
  reference: string;
  kind: "payin" | "transfer";
  amountKobo: Kobo;
  status: ProviderTransferStatus | "success";
  occurredAt: Date;
  customerCode?: string;
}

export type PaymentWebhookEvent =
  | {
      type: "payin.confirmed";
      eventKey: string;
      reference: string;
      amountKobo: Kobo;
      customerCode: string;
      paidAt: Date;
      channel: string;
    }
  | {
      type: "transfer.updated";
      eventKey: string;
      reference: string;
      status: Exclude<ProviderTransferStatus, "not_found">;
      providerTransferCode?: string;
      failureReason?: string;
    }
  | {
      type: "virtual_account.updated";
      eventKey: string;
      customerCode: string;
      status: "active" | "failed";
      accountNumber?: string;
      accountName?: string;
      bankName?: string;
    }
  | { type: "ignored"; eventKey: string; rawType: string };

/**
 * Thrown on timeouts, network errors and 5xx: the outcome is UNKNOWN, so callers must verify
 * before retrying (never blind-retry a money movement).
 */
export class ProviderUnavailableError extends Error {
  constructor(
    message = "payment provider unavailable",
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "ProviderUnavailableError";
  }
}

/** Thrown when the provider definitively rejected the request (4xx). Safe to treat as failed. */
export class ProviderRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderRejectedError";
  }
}

export interface PaymentProvider {
  readonly name: string;
  createVirtualAccount(customer: ProviderCustomer): Promise<VirtualAccountResult>;
  listBanks(): Promise<Bank[]>;
  resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount>;
  createRecipient(input: RecipientInput): Promise<{ recipientCode: string }>;
  initiateTransfer(req: TransferRequest): Promise<TransferResult>;
  verifyTransfer(reference: string): Promise<TransferResult>;
  listTransactions(window: { from: Date; to: Date }): Promise<ProviderTransaction[]>;
  /** Verifies the signature over the RAW body; returns null when the signature is invalid. */
  parseWebhook(rawBody: string, headers: Headers): Promise<PaymentWebhookEvent | null>;
}
