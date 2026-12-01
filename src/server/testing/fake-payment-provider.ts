/**
 * In-memory PaymentProvider used by tests. Behaves like a real provider in the ways that
 * matter for money safety:
 *  - it dedupes transfers by reference (a second initiate with the same reference returns the
 *    existing transfer instead of paying twice);
 *  - it can time out BEFORE or AFTER actually creating the transfer, so tests can prove that
 *    our code verifies before retrying.
 */
import {
  type Bank,
  type PaymentProvider,
  type PaymentWebhookEvent,
  type ProviderTransaction,
  ProviderRejectedError,
  ProviderUnavailableError,
  type ProviderTransferStatus,
  type RecipientInput,
  type ResolvedAccount,
  type TransferRequest,
  type TransferResult,
  type VirtualAccountResult,
} from "@/server/ports/PaymentProvider";

export type InitiateBehaviour =
  | "success"
  | "pending"
  | "failed"
  | "timeout_before_send" // network error, provider never saw it
  | "timeout_after_send" // provider created it (pending) but we never got the response
  | "reject"; // 4xx

interface ProviderTransfer {
  reference: string;
  amountKobo: bigint;
  recipientCode: string;
  status: Exclude<ProviderTransferStatus, "not_found">;
  code: string;
}

export class FakePaymentProvider implements PaymentProvider {
  readonly name = "fake";
  readonly providerTransfers = new Map<string, ProviderTransfer>();
  readonly initiateCalls: TransferRequest[] = [];
  readonly verifyCalls: string[] = [];
  readonly recipients: RecipientInput[] = [];
  /** Consumed one per initiate call; falls back to `defaultInitiate`. */
  initiateQueue: InitiateBehaviour[] = [];
  defaultInitiate: InitiateBehaviour = "success";
  /** Number of upcoming verify calls that should time out. */
  verifyFailures = 0;
  private seq = 0;

  async createVirtualAccount(): Promise<VirtualAccountResult> {
    this.seq += 1;
    return {
      status: "active",
      customerCode: `CUS_fake${this.seq}`,
      accountNumber: `99${String(this.seq).padStart(8, "0")}`,
      accountName: "PaySplit / Test User",
      bankName: "Test Bank",
    };
  }

  async listBanks(): Promise<Bank[]> {
    return [
      { code: "058", name: "GTBank" },
      { code: "044", name: "Access Bank" },
    ];
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount> {
    return { accountNumber, bankCode, accountName: "TEST ACCOUNT HOLDER" };
  }

  async createRecipient(input: RecipientInput) {
    this.recipients.push(input);
    return { recipientCode: `RCP_fake${this.recipients.length}` };
  }

  async initiateTransfer(req: TransferRequest): Promise<TransferResult> {
    this.initiateCalls.push(req);
    const behaviour = this.initiateQueue.shift() ?? this.defaultInitiate;

    const existing = this.providerTransfers.get(req.reference);
    if (existing && behaviour !== "timeout_before_send") {
      // Provider-side idempotency: same reference never pays twice.
      return { status: existing.status, providerTransferCode: existing.code };
    }

    switch (behaviour) {
      case "timeout_before_send":
        throw new ProviderUnavailableError("timeout (request never reached provider)");
      case "timeout_after_send":
        this.store(req, "pending");
        throw new ProviderUnavailableError("timeout (provider created the transfer)");
      case "reject":
        throw new ProviderRejectedError("Invalid recipient");
      default: {
        const t = this.store(req, behaviour);
        return {
          status: t.status,
          providerTransferCode: t.code,
          failureReason: behaviour === "failed" ? "Bank declined" : undefined,
        };
      }
    }
  }

  async verifyTransfer(reference: string): Promise<TransferResult> {
    this.verifyCalls.push(reference);
    if (this.verifyFailures > 0) {
      this.verifyFailures -= 1;
      throw new ProviderUnavailableError("verify timeout");
    }
    const t = this.providerTransfers.get(reference);
    return t ? { status: t.status, providerTransferCode: t.code } : { status: "not_found" };
  }

  async listTransactions(): Promise<ProviderTransaction[]> {
    return [...this.providerTransfers.values()].map((t) => ({
      reference: t.reference,
      kind: "transfer",
      amountKobo: t.amountKobo,
      status: t.status,
      occurredAt: new Date(),
    }));
  }

  async parseWebhook(_raw: string, _headers: Headers): Promise<PaymentWebhookEvent | null> {
    return null;
  }

  /** Simulate the provider finishing a transfer later (what a webhook would report). */
  setStatus(reference: string, status: ProviderTransfer["status"]) {
    const t = this.providerTransfers.get(reference);
    if (!t) throw new Error(`no provider transfer ${reference}`);
    t.status = status;
  }

  /** How many distinct transfers exist at the "provider" (i.e. how many times money moved). */
  get transferCount() {
    return this.providerTransfers.size;
  }

  private store(req: TransferRequest, status: ProviderTransfer["status"]) {
    const t: ProviderTransfer = {
      reference: req.reference,
      amountKobo: req.amountKobo,
      recipientCode: req.recipientCode,
      status,
      code: `TRF_${req.reference.slice(-8)}`,
    };
    this.providerTransfers.set(req.reference, t);
    return t;
  }
}
