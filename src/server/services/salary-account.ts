/**
 * Dedicated salary (virtual) account — FR-07. Provisioned only after KYC approval, once per user
 * (virtual_accounts.user_id is unique), idempotent on repeat calls.
 */
import { eq } from "drizzle-orm";
import { assertEligible } from "@/server/core/eligibility";
import { eligibilitySubject } from "@/server/core/executions";
import { getSalaryBalance } from "@/server/core/ledger";
import type { DbOrTx } from "@/server/db";
import { virtualAccounts } from "@/server/db/schema";
import { logger } from "@/server/logger";
import type { PaymentProvider } from "@/server/ports/PaymentProvider";
import { ProviderRejectedError, ProviderUnavailableError } from "@/server/ports/PaymentProvider";
import { writeAudit } from "@/server/security/audit";
import type { UserRow } from "@/server/services/users";

export async function getSalaryAccount(db: DbOrTx, user: UserRow) {
  const [va] = await db.select().from(virtualAccounts).where(eq(virtualAccounts.userId, user.id));
  const balanceKobo = await getSalaryBalance(db, user.id);
  return {
    status: va?.status ?? "not_requested",
    accountNumber: va?.accountNumber ?? null,
    accountName: va?.accountName ?? null,
    bankName: va?.bankName ?? null,
    balanceKobo,
    eligible: user.kycStatus === "approved",
  };
}

export async function provisionSalaryAccount(db: DbOrTx, provider: PaymentProvider, user: UserRow) {
  assertEligible(eligibilitySubject(user), "provision_account");
  const [existing] = await db
    .select()
    .from(virtualAccounts)
    .where(eq(virtualAccounts.userId, user.id));
  if (existing?.status === "active") return getSalaryAccount(db, user);

  await db
    .insert(virtualAccounts)
    .values({ userId: user.id, provider: provider.name, status: "pending" })
    .onConflictDoUpdate({
      target: virtualAccounts.userId,
      set: { status: "pending", updatedAt: new Date() },
    });

  try {
    const r = await provider.createVirtualAccount({
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phoneE164,
    });
    await db
      .update(virtualAccounts)
      .set({
        provider: provider.name,
        providerCustomerCode: r.customerCode,
        accountNumber: r.accountNumber ?? null,
        accountName: r.accountName ?? null,
        bankName: r.bankName ?? null,
        status: r.status,
        updatedAt: new Date(),
      })
      .where(eq(virtualAccounts.userId, user.id));
    await writeAudit(db, {
      actorUserId: user.id,
      actorRole: "user",
      action: "salary_account.provisioned",
      targetType: "virtual_account",
      targetId: user.id,
      metadata: { provider: provider.name, status: r.status },
    });
  } catch (e) {
    const status = e instanceof ProviderUnavailableError ? "pending" : "failed";
    await db
      .update(virtualAccounts)
      .set({ status, updatedAt: new Date() })
      .where(eq(virtualAccounts.userId, user.id));
    logger.error({ err: (e as Error).message, status }, "salary account provisioning failed");
    if (e instanceof ProviderRejectedError || e instanceof ProviderUnavailableError) {
      return {
        ...(await getSalaryAccount(db, user)),
        error: "We couldn't open your salary account just now. Please retry shortly.",
      };
    }
    throw e;
  }
  return getSalaryAccount(db, user);
}
