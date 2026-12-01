/**
 * Wallets & beneficiaries (FR-09..FR-13). Every function is scoped by userId: another user's
 * id behaves exactly like a missing one (404), so ids cannot be probed (IDOR).
 */
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { assertEligible } from "@/server/core/eligibility";
import { DomainError } from "@/server/core/errors";
import { eligibilitySubject } from "@/server/core/executions";
import { ensureWalletAccount, getBalances } from "@/server/core/ledger";
import { maskTail } from "@/server/core/money";
import type { DbOrTx } from "@/server/db";
import {
  beneficiaries,
  ledgerAccounts,
  ledgerEntries,
  ledgerTransactions,
  splitRules,
  transfers,
  wallets,
} from "@/server/db/schema";
import type { PaymentProvider } from "@/server/ports/PaymentProvider";
import { writeAudit } from "@/server/security/audit";
import { decryptPii, protectPii } from "@/server/security/crypto";
import type { UserRow } from "@/server/services/users";
import type { CreateBeneficiaryInput, CreateWalletInput } from "@/shared/schemas/destinations";

interface Ctx {
  ip?: string | null;
  userAgent?: string | null;
}

/** Postgres unique violation -> 409 with a friendly message. */
export function isUniqueViolation(e: unknown): boolean {
  for (let x: unknown = e; x; x = (x as { cause?: unknown }).cause) {
    if ((x as { code?: string }).code === "23505") return true;
  }
  return false;
}

// ---------------------------------------------------------------- wallets

async function linkedRules(db: DbOrTx, userId: string) {
  const rows = await db
    .select({
      id: splitRules.id,
      walletId: splitRules.walletId,
      beneficiaryId: splitRules.beneficiaryId,
      status: splitRules.status,
      name: splitRules.name,
    })
    .from(splitRules)
    .where(and(eq(splitRules.userId, userId), isNull(splitRules.deletedAt)));
  return rows;
}

export async function listWallets(
  db: DbOrTx,
  userId: string,
  opts: { includeArchived?: boolean } = {},
) {
  const rows = await db
    .select({ wallet: wallets, accountId: ledgerAccounts.id })
    .from(wallets)
    .leftJoin(ledgerAccounts, eq(ledgerAccounts.walletId, wallets.id))
    .where(
      and(
        eq(wallets.userId, userId),
        opts.includeArchived ? undefined : isNull(wallets.archivedAt),
      ),
    )
    .orderBy(desc(wallets.createdAt));
  const balances = await getBalances(
    db,
    rows.map((r) => r.accountId).filter((x): x is string => !!x),
  );
  const rules = await linkedRules(db, userId);
  return rows.map(({ wallet, accountId }) => {
    const rule = rules.find((r) => r.walletId === wallet.id);
    return {
      ...wallet,
      balanceKobo: accountId ? (balances.get(accountId) ?? 0n) : 0n,
      rule: rule ? { id: rule.id, status: rule.status, name: rule.name } : null,
    };
  });
}

export async function getWallet(db: DbOrTx, userId: string, id: string) {
  const all = await listWallets(db, userId, { includeArchived: true });
  const w = all.find((x) => x.id === id);
  if (!w) throw new DomainError("NOT_FOUND", "Wallet not found");
  return w;
}

export async function createWallet(
  db: DbOrTx,
  user: UserRow,
  input: CreateWalletInput,
  ctx: Ctx = {},
) {
  assertEligible(eligibilitySubject(user), "configure");
  const [w] = await db
    .insert(wallets)
    .values({
      userId: user.id,
      name: input.name,
      category: input.category,
      targetKobo: input.targetKobo ? BigInt(input.targetKobo) : null,
      description: input.description ?? null,
    })
    .returning();
  await ensureWalletAccount(db, user.id, w.id);
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "wallet.create",
    targetType: "wallet",
    targetId: w.id,
    metadata: { category: w.category },
    ...ctx,
  });
  return getWallet(db, user.id, w.id);
}

export async function updateWallet(
  db: DbOrTx,
  user: UserRow,
  id: string,
  input: Partial<CreateWalletInput>,
  ctx: Ctx = {},
) {
  const current = await getWallet(db, user.id, id);
  if (current.archivedAt) throw new DomainError("CONFLICT", "This wallet is archived");
  await db
    .update(wallets)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.targetKobo !== undefined
        ? { targetKobo: input.targetKobo ? BigInt(input.targetKobo) : null }
        : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(wallets.id, id), eq(wallets.userId, user.id)));
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "wallet.update",
    targetType: "wallet",
    targetId: id,
    metadata: { fields: Object.keys(input) },
    ...ctx,
  });
  return getWallet(db, user.id, id);
}

export async function archiveWallet(db: DbOrTx, user: UserRow, id: string, ctx: Ctx = {}) {
  const w = await getWallet(db, user.id, id);
  if (w.balanceKobo > 0n) {
    throw new DomainError(
      "CONFLICT",
      "Move this wallet's balance to your salary account before deleting it.",
    );
  }
  await db
    .update(wallets)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(eq(wallets.id, id));
  if (w.rule) {
    await db
      .update(splitRules)
      .set({ deletedAt: new Date(), status: "paused", updatedAt: new Date() })
      .where(eq(splitRules.id, w.rule.id));
  }
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "wallet.delete",
    targetType: "wallet",
    targetId: id,
    ...ctx,
  });
}

export async function walletActivity(db: DbOrTx, userId: string, id: string) {
  await getWallet(db, userId, id);
  const [acct] = await db
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .where(eq(ledgerAccounts.walletId, id));
  if (!acct) return [];
  const rows = await db
    .select({
      id: ledgerEntries.id,
      direction: ledgerEntries.direction,
      amountKobo: ledgerEntries.amountKobo,
      createdAt: ledgerEntries.createdAt,
      kind: ledgerTransactions.kind,
      description: ledgerTransactions.description,
      reference: ledgerTransactions.reference,
      executionId: ledgerTransactions.executionId,
    })
    .from(ledgerEntries)
    .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, ledgerEntries.txnId))
    .where(eq(ledgerEntries.accountId, acct.id))
    .orderBy(desc(ledgerEntries.createdAt))
    .limit(100);
  // Wallet accounts are credit-normal: credit = money in.
  return rows.map((r) => ({ ...r, flow: r.direction === "credit" ? "in" : "out" }));
}

// ---------------------------------------------------------------- beneficiaries

function presentBeneficiary(b: typeof beneficiaries.$inferSelect) {
  const {
    accountNumberEncrypted: _e,
    accountNumberHash: _h,
    providerRecipientCode: _r,
    ...rest
  } = b;
  return { ...rest, accountNumberMasked: maskTail(`******${b.accountNumberLast4}`) };
}

export async function listBeneficiaries(db: DbOrTx, userId: string) {
  const rows = await db
    .select()
    .from(beneficiaries)
    .where(and(eq(beneficiaries.userId, userId), isNull(beneficiaries.archivedAt)))
    .orderBy(desc(beneficiaries.createdAt));
  const rules = await linkedRules(db, userId);
  return rows.map((b) => {
    const rule = rules.find((r) => r.beneficiaryId === b.id);
    return {
      ...presentBeneficiary(b),
      rule: rule ? { id: rule.id, status: rule.status, name: rule.name } : null,
    };
  });
}

export async function getBeneficiary(db: DbOrTx, userId: string, id: string) {
  const [b] = await db
    .select()
    .from(beneficiaries)
    .where(and(eq(beneficiaries.id, id), eq(beneficiaries.userId, userId)));
  if (!b) throw new DomainError("NOT_FOUND", "Beneficiary not found");
  const rules = await linkedRules(db, userId);
  const rule = rules.find((r) => r.beneficiaryId === b.id);
  return {
    ...presentBeneficiary(b),
    rule: rule ? { id: rule.id, status: rule.status, name: rule.name } : null,
  };
}

/** Full account number, only on explicit "reveal" by the owner (audited). */
export async function revealBeneficiaryAccount(
  db: DbOrTx,
  user: UserRow,
  id: string,
  ctx: Ctx = {},
) {
  const [b] = await db
    .select({ enc: beneficiaries.accountNumberEncrypted })
    .from(beneficiaries)
    .where(and(eq(beneficiaries.id, id), eq(beneficiaries.userId, user.id)));
  if (!b) throw new DomainError("NOT_FOUND", "Beneficiary not found");
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "beneficiary.reveal",
    targetType: "beneficiary",
    targetId: id,
    ...ctx,
  });
  return { accountNumber: decryptPii(b.enc) };
}

export async function createBeneficiary(
  db: DbOrTx,
  provider: PaymentProvider,
  user: UserRow,
  input: CreateBeneficiaryInput,
  ctx: Ctx = {},
) {
  assertEligible(eligibilitySubject(user), "configure");
  const banks = await provider.listBanks();
  const bank = banks.find((b) => b.code === input.bankCode);
  if (!bank)
    throw new DomainError("VALIDATION", "Select a valid bank", { bankCode: "Unknown bank" });
  // The account name always comes from the provider, never from the client.
  const resolved = await provider.resolveAccount(input.accountNumber, input.bankCode);
  const pii = protectPii(`${input.bankCode}:${input.accountNumber}`);
  const dup = await db
    .select({ id: beneficiaries.id })
    .from(beneficiaries)
    .where(
      and(
        eq(beneficiaries.userId, user.id),
        eq(beneficiaries.accountNumberHash, pii.hash),
        isNull(beneficiaries.archivedAt),
      ),
    );
  if (dup.length) throw new DomainError("CONFLICT", "You've already added this bank account.");
  const acct = protectPii(input.accountNumber);
  const [b] = await db
    .insert(beneficiaries)
    .values({
      userId: user.id,
      name: input.name,
      category: input.category,
      bankCode: input.bankCode,
      bankName: bank.name,
      accountNumberEncrypted: acct.encrypted,
      accountNumberLast4: acct.last4,
      accountNumberHash: pii.hash,
      accountName: resolved.accountName,
      narration: input.narration ?? null,
    })
    .returning();
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "beneficiary.create",
    targetType: "beneficiary",
    targetId: b.id,
    metadata: { bankCode: input.bankCode, last4: acct.last4 },
    ...ctx,
  });
  return getBeneficiary(db, user.id, b.id);
}

export async function updateBeneficiary(
  db: DbOrTx,
  user: UserRow,
  id: string,
  input: {
    name?: string;
    category?: CreateBeneficiaryInput["category"];
    narration?: string | null;
  },
  ctx: Ctx = {},
) {
  await getBeneficiary(db, user.id, id);
  await db
    .update(beneficiaries)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(beneficiaries.id, id), eq(beneficiaries.userId, user.id)));
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "beneficiary.update",
    targetType: "beneficiary",
    targetId: id,
    metadata: { fields: Object.keys(input) },
    ...ctx,
  });
  return getBeneficiary(db, user.id, id);
}

export async function archiveBeneficiary(db: DbOrTx, user: UserRow, id: string, ctx: Ctx = {}) {
  const b = await getBeneficiary(db, user.id, id);
  const inflight = await db
    .select({ id: transfers.id })
    .from(transfers)
    .where(
      and(
        eq(transfers.beneficiaryId, id),
        inArray(transfers.status, ["pending", "unknown", "retrying"]),
      ),
    );
  if (inflight.length)
    throw new DomainError("CONFLICT", "A transfer to this beneficiary is still in progress.");
  await db
    .update(beneficiaries)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(eq(beneficiaries.id, id));
  if (b.rule) {
    await db
      .update(splitRules)
      .set({ deletedAt: new Date(), status: "paused", updatedAt: new Date() })
      .where(eq(splitRules.id, b.rule.id));
  }
  await writeAudit(db, {
    actorUserId: user.id,
    actorRole: "user",
    action: "beneficiary.delete",
    targetType: "beneficiary",
    targetId: id,
    ...ctx,
  });
}

export async function beneficiaryTransfers(db: DbOrTx, userId: string, id: string) {
  await getBeneficiary(db, userId, id);
  return db
    .select({
      id: transfers.id,
      amountKobo: transfers.amountKobo,
      status: transfers.status,
      reference: transfers.reference,
      failureReason: transfers.failureReason,
      createdAt: transfers.createdAt,
      finalizedAt: transfers.finalizedAt,
    })
    .from(transfers)
    .where(and(eq(transfers.beneficiaryId, id), eq(transfers.userId, userId)))
    .orderBy(desc(transfers.createdAt))
    .limit(100);
}
