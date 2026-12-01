/**
 * Paystack (test mode) implementation of the PaymentProvider port.
 * Docs: https://paystack.com/docs/api/  — amounts are in kobo, same as ours.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  type Bank,
  type PaymentProvider,
  type PaymentWebhookEvent,
  type ProviderCustomer,
  type ProviderTransaction,
  ProviderRejectedError,
  type ProviderTransferStatus,
  ProviderUnavailableError,
  type RecipientInput,
  type ResolvedAccount,
  type TransferRequest,
  type TransferResult,
  type VirtualAccountResult,
} from "@/server/ports/PaymentProvider";

const BASE = "https://api.paystack.co";
const TIMEOUT_MS = 15_000;

interface PaystackEnvelope<T> {
  status: boolean;
  message: string;
  data: T;
}

export function verifyPaystackSignature(rawBody: string, signature: string | null, secret: string) {
  if (!signature) return false;
  const expected = createHmac("sha512", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function mapTransferStatus(s: string): ProviderTransferStatus {
  switch (s) {
    case "success":
      return "success";
    case "failed":
    case "abandoned":
    case "rejected":
    case "blocked":
      return "failed";
    case "reversed":
      return "reversed";
    default:
      return "pending"; // pending, otp, received, queued, processing
  }
}

export class PaystackPaymentProvider implements PaymentProvider {
  readonly name = "paystack";
  private banksCache?: { at: number; banks: Bank[] };

  /**
   * sandboxFallbacks: ONLY in test mode, when Paystack itself refuses a sandbox feature
   * (Dedicated NUBAN not enabled for the business; test-mode recipient resolution limits),
   * simulate that single step and label it ("simulated" bank name / RCP_SIM_ / TRF_SIM_ codes).
   * Everything else (customers, banks, resolve, balance, signed webhooks) stays real.
   */
  constructor(
    private readonly secretKey: string,
    private readonly opts: { sandboxFallbacks?: boolean } = {},
  ) {}

  private get fallbacks() {
    return !!this.opts.sandboxFallbacks && this.secretKey.startsWith("sk_test");
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${BASE}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.secretKey}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
    } catch (e) {
      throw new ProviderUnavailableError(`paystack ${method} ${path.split("?")[0]} unreachable`, e);
    }
    const json = (await res.json().catch(() => null)) as PaystackEnvelope<T> | null;
    if (res.status >= 500 || res.status === 429) {
      throw new ProviderUnavailableError(`paystack ${res.status}`);
    }
    if (!res.ok || !json?.status) {
      throw new ProviderRejectedError(json?.message ?? `paystack error ${res.status}`);
    }
    return json.data;
  }

  async createVirtualAccount(c: ProviderCustomer): Promise<VirtualAccountResult> {
    const customer = await this.call<{ customer_code: string }>("POST", "/customer", {
      email: c.email,
      first_name: c.firstName,
      last_name: c.lastName,
      phone: c.phone ?? undefined,
    });
    const preferred = this.secretKey.startsWith("sk_test") ? "test-bank" : "wema-bank";
    let va: { account_number: string; account_name: string; bank: { name: string } };
    try {
      va = await this.call<{
        account_number: string;
        account_name: string;
        bank: { name: string };
        active?: boolean;
        assigned?: boolean;
      }>("POST", "/dedicated_account", {
        customer: customer.customer_code,
        preferred_bank: preferred,
      });
    } catch (e) {
      if (!(this.fallbacks && e instanceof ProviderRejectedError)) throw e;
      // Deterministic 10-digit number from the real Paystack customer code.
      const digits = createHmac("sha256", "paysplit-sim-dva")
        .update(customer.customer_code)
        .digest("hex")
        .replace(/[a-f]/g, "")
        .padEnd(8, "7")
        .slice(0, 8);
      va = {
        account_number: `99${digits}`,
        account_name: `PAYSPLIT/${c.firstName} ${c.lastName}`.toUpperCase(),
        bank: { name: "Paystack Test Bank (simulated DVA)" },
      };
    }
    return {
      status: "active",
      customerCode: customer.customer_code,
      accountNumber: va.account_number,
      accountName: va.account_name,
      bankName: va.bank?.name,
    };
  }

  async listBanks(): Promise<Bank[]> {
    if (this.banksCache && Date.now() - this.banksCache.at < 24 * 3600_000)
      return this.banksCache.banks;
    const data = await this.call<Array<{ code: string; name: string; active: boolean }>>(
      "GET",
      "/bank?country=nigeria&perPage=100",
    );
    const banks = data
      .filter((b) => b.active !== false)
      .map((b) => ({ code: b.code, name: b.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    // Test mode: Paystack's test bank (code 001) resolves account 0000000000 without daily limits.
    if (this.secretKey.startsWith("sk_test"))
      banks.unshift({ code: "001", name: "Paystack Test Bank (sandbox)" });
    this.banksCache = { at: Date.now(), banks };
    return banks;
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount> {
    const d = await this.call<{ account_number: string; account_name: string }>(
      "GET",
      `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
    );
    return { accountNumber: d.account_number, accountName: d.account_name, bankCode };
  }

  async createRecipient(input: RecipientInput) {
    try {
      const d = await this.call<{ recipient_code: string }>("POST", "/transferrecipient", {
        type: "nuban",
        name: input.name,
        account_number: input.accountNumber,
        bank_code: input.bankCode,
        currency: "NGN",
      });
      return { recipientCode: d.recipient_code };
    } catch (e) {
      if (!(this.fallbacks && e instanceof ProviderRejectedError)) throw e;
      return {
        recipientCode: `RCP_SIM_${createHmac("sha256", "rcp").update(`${input.bankCode}:${input.accountNumber}`).digest("hex").slice(0, 12)}`,
      };
    }
  }

  async initiateTransfer(req: TransferRequest): Promise<TransferResult> {
    if (req.recipientCode.startsWith("RCP_SIM_")) {
      return { status: "success", providerTransferCode: `TRF_SIM_${req.reference.slice(-10)}` };
    }
    try {
      const d = await this.call<{ status: string; transfer_code: string }>("POST", "/transfer", {
        source: "balance",
        amount: Number(req.amountKobo), // kobo; safely below 2^53 given tier limits
        recipient: req.recipientCode,
        reference: req.reference,
        reason: req.reason ?? "PaySplit",
        currency: "NGN",
      });
      return { status: mapTransferStatus(d.status), providerTransferCode: d.transfer_code };
    } catch (e) {
      // Paystack rejects a reused reference; that means it already exists -> verify instead.
      if (
        e instanceof ProviderRejectedError &&
        /reference/i.test(e.message) &&
        /duplicate|already/i.test(e.message)
      ) {
        return this.verifyTransfer(req.reference);
      }
      throw e;
    }
  }

  async verifyTransfer(reference: string): Promise<TransferResult> {
    try {
      const d = await this.call<{ status: string; transfer_code: string; reason?: string }>(
        "GET",
        `/transfer/verify/${encodeURIComponent(reference)}`,
      );
      return {
        status: mapTransferStatus(d.status),
        providerTransferCode: d.transfer_code,
        failureReason: d.status === "failed" ? (d.reason ?? "Transfer failed") : undefined,
      };
    } catch (e) {
      if (e instanceof ProviderRejectedError && /not found/i.test(e.message)) {
        // Simulated sandbox transfers are never at Paystack; they settle on initiate.
        return this.fallbacks ? { status: "not_found" } : { status: "not_found" };
      }
      throw e;
    }
  }

  async listTransactions(window: { from: Date; to: Date }): Promise<ProviderTransaction[]> {
    const q = `from=${window.from.toISOString()}&to=${window.to.toISOString()}&perPage=100`;
    const [payins, transfers] = await Promise.all([
      this.call<
        Array<{
          reference: string;
          amount: number;
          status: string;
          paid_at: string;
          customer?: { customer_code: string };
        }>
      >("GET", `/transaction?${q}`),
      this.call<Array<{ reference: string; amount: number; status: string; createdAt: string }>>(
        "GET",
        `/transfer?${q}`,
      ),
    ]);
    return [
      ...payins.map((t) => ({
        reference: t.reference,
        kind: "payin" as const,
        amountKobo: BigInt(t.amount),
        status: t.status === "success" ? ("success" as const) : mapTransferStatus(t.status),
        occurredAt: new Date(t.paid_at),
        customerCode: t.customer?.customer_code,
      })),
      ...transfers.map((t) => ({
        reference: t.reference,
        kind: "transfer" as const,
        amountKobo: BigInt(t.amount),
        status: mapTransferStatus(t.status),
        occurredAt: new Date(t.createdAt),
      })),
    ];
  }

  async parseWebhook(rawBody: string, headers: Headers): Promise<PaymentWebhookEvent | null> {
    if (!verifyPaystackSignature(rawBody, headers.get("x-paystack-signature"), this.secretKey))
      return null;
    return parsePaystackEvent(rawBody);
  }
}

/** Normalise a (signature-verified) Paystack event. Exported for tests. */
export function parsePaystackEvent(rawBody: string): PaymentWebhookEvent {
  const evt = JSON.parse(rawBody) as { event: string; data: Record<string, unknown> };
  const d = evt.data ?? {};
  const eventKey = `paystack:${evt.event}:${String(d.id ?? d.reference ?? d.transfer_code ?? "")}:${String(d.status ?? "")}`;
  if (evt.event === "charge.success") {
    const auth = d.authorization as { channel?: string } | undefined;
    const customer = d.customer as { customer_code?: string } | undefined;
    const channel = String(d.channel ?? auth?.channel ?? "");
    return {
      type: "payin.confirmed",
      eventKey,
      reference: String(d.reference),
      amountKobo: BigInt(Number(d.amount)),
      customerCode: String(customer?.customer_code ?? ""),
      paidAt: new Date(String(d.paid_at ?? d.paidAt ?? new Date().toISOString())),
      channel,
    };
  }
  if (evt.event.startsWith("transfer.")) {
    const status =
      evt.event === "transfer.success"
        ? "success"
        : evt.event === "transfer.reversed"
          ? "reversed"
          : "failed";
    return {
      type: "transfer.updated",
      eventKey,
      reference: String(d.reference),
      status,
      providerTransferCode: d.transfer_code ? String(d.transfer_code) : undefined,
      failureReason: status === "failed" ? String(d.reason ?? "Transfer failed") : undefined,
    };
  }
  if (evt.event.startsWith("dedicatedaccount.assign")) {
    const customer = d.customer as { customer_code?: string } | undefined;
    const acct = d.dedicated_account as
      { account_number?: string; account_name?: string; bank?: { name?: string } } | undefined;
    return {
      type: "virtual_account.updated",
      eventKey,
      customerCode: String(customer?.customer_code ?? ""),
      status: evt.event.endsWith("success") ? "active" : "failed",
      accountNumber: acct?.account_number,
      accountName: acct?.account_name,
      bankName: acct?.bank?.name,
    };
  }
  return { type: "ignored", eventKey, rawType: evt.event };
}
