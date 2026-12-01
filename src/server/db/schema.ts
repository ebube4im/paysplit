/**
 * Drizzle schema (PLAN.md §3).
 *
 * Conventions: money = bigint kobo (mode "bigint"); percentages = basis points int;
 * timestamptz everywhere; uuid PKs; every user-owned row carries user_id and every query is
 * scoped by it. Column names are snake_case (drizzle `casing: "snake_case"`).
 *
 * Database-level guarantees that Drizzle cannot express (immutability triggers, the deferred
 * Σdebits = Σcredits constraint, non-negative user balances, append-only audit log, the
 * account_balances view and RLS) live in the custom SQL migration `0001_ledger_guards.sql`.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------- helpers
const id = () => uuid().primaryKey().defaultRandom();
const ts = () => timestamp({ withTimezone: true });
const createdAt = () => ts().defaultNow().notNull();
const kobo = () => bigint({ mode: "bigint" });
const currency = () => char({ length: 3 }).default("NGN").notNull();

// ---------------------------------------------------------------- enums
export const userRole = pgEnum("user_role", ["user", "admin"]);
export const kycStatus = pgEnum("kyc_status", [
  "not_started",
  "in_progress",
  "pending_review",
  "action_required",
  "approved",
  "rejected",
  "reverification_required",
]);
export const kycCheckStatus = pgEnum("kyc_check_status", [
  "not_started",
  "pending",
  "passed",
  "failed",
]);
export const kycMethod = pgEnum("kyc_method", ["bvn", "nin", "intl_document"]);
export const virtualAccountStatus = pgEnum("virtual_account_status", [
  "not_requested",
  "pending",
  "active",
  "failed",
]);
export const walletCategory = pgEnum("wallet_category", [
  "Savings",
  "Emergency",
  "Rent",
  "Bills",
  "Education",
  "Travel",
  "Investment",
  "Other",
]);
export const beneficiaryCategory = pgEnum("beneficiary_category", [
  "Family",
  "Personal",
  "Rent",
  "Utilities",
  "Education",
  "Bills",
  "Other",
]);
export const destinationType = pgEnum("destination_type", ["wallet", "beneficiary"]);
export const ruleMethod = pgEnum("rule_method", ["fixed", "percentage"]);
export const ruleStatus = pgEnum("rule_status", ["draft", "active", "paused"]);
export const salaryPaymentStatus = pgEnum("salary_payment_status", [
  "pending",
  "confirmed",
  "reversed",
]);
export const executionTrigger = pgEnum("execution_trigger", ["automatic", "manual", "admin_payin"]);
export const executionStatus = pgEnum("execution_status", [
  "pending",
  "successful",
  "partially_completed",
  "failed",
]);
export const allocationStatus = pgEnum("allocation_status", [
  "pending",
  "success",
  "failed",
  "skipped_insufficient_funds",
  "skipped_ineligible",
  "skipped_zero_amount",
]);
export const transferStatus = pgEnum("transfer_status", [
  "pending",
  "unknown",
  "retrying",
  "success",
  "failed",
  "reversed",
]);
export const ledgerAccountType = pgEnum("ledger_account_type", [
  "user_salary",
  "user_wallet",
  "transfers_in_flight",
  "provider_cash",
  "external_payouts",
  "fees",
]);
export const entryDirection = pgEnum("entry_direction", ["debit", "credit"]);
export const ledgerTxnKind = pgEnum("ledger_txn_kind", [
  "salary_in",
  "wallet_allocation",
  "beneficiary_transfer_initiated",
  "beneficiary_transfer_settled",
  "beneficiary_transfer_reversed",
  "wallet_to_salary",
  "fee",
  "reversal",
]);
export const notificationChannel = pgEnum("notification_channel", ["email", "in_app"]);
export const reconciliationIssueType = pgEnum("reconciliation_issue_type", [
  "missing_locally",
  "missing_at_provider",
  "amount_mismatch",
  "status_mismatch",
]);

// ---------------------------------------------------------------- identity & onboarding
export const users = pgTable(
  "users",
  {
    id: uuid().primaryKey(), // = Supabase auth uid
    email: text().notNull(),
    firstName: text().notNull(),
    lastName: text().notNull(),
    role: userRole().default("user").notNull(),
    country: char({ length: 2 }),
    phoneE164: text(),
    timezone: text().default("Africa/Lagos").notNull(),
    expectedSalaryDay: smallint(),
    kycStatus: kycStatus().default("not_started").notNull(), // denormalised from kyc_verifications
    kycTier: smallint().default(0).notNull(),
    emailVerifiedAt: ts(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
    closedAt: ts(),
  },
  (t) => [
    uniqueIndex("users_email_uq").on(sql`lower(${t.email})`),
    check("users_salary_day_ck", sql`${t.expectedSalaryDay} between 1 and 31`),
  ],
);

export const kycVerifications = pgTable(
  "kyc_verifications",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    provider: text().notNull(),
    method: kycMethod().notNull(),
    idNumberEncrypted: text(),
    idNumberLast4: text(),
    idNumberHash: text(),
    identityStatus: kycCheckStatus().default("not_started").notNull(),
    livenessStatus: kycCheckStatus().default("not_started").notNull(),
    overallStatus: kycStatus().default("in_progress").notNull(),
    providerReference: text(),
    failureReason: text(),
    tier: smallint().default(0).notNull(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
    completedAt: ts(),
  },
  (t) => [
    uniqueIndex("kyc_provider_ref_uq").on(t.provider, t.providerReference),
    index("kyc_user_idx").on(t.userId, t.createdAt),
  ],
);

export const virtualAccounts = pgTable("virtual_accounts", {
  id: id(),
  userId: uuid()
    .notNull()
    .unique()
    .references(() => users.id),
  provider: text().notNull(),
  providerCustomerCode: text(),
  accountNumber: text(),
  accountName: text(),
  bankName: text(),
  status: virtualAccountStatus().default("not_requested").notNull(),
  rawMetadata: jsonb(),
  createdAt: createdAt(),
  updatedAt: createdAt(),
});

// ---------------------------------------------------------------- destinations
export const wallets = pgTable(
  "wallets",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    name: text().notNull(),
    category: walletCategory().notNull(),
    targetKobo: kobo(),
    description: text(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
    archivedAt: ts(),
  },
  (t) => [
    index("wallets_user_idx").on(t.userId),
    check("wallets_target_ck", sql`${t.targetKobo} is null or ${t.targetKobo} > 0`),
  ],
);

export const beneficiaries = pgTable(
  "beneficiaries",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    name: text().notNull(),
    category: beneficiaryCategory().notNull(),
    bankCode: text().notNull(),
    bankName: text().notNull(),
    accountNumberEncrypted: text().notNull(),
    accountNumberLast4: text().notNull(),
    accountNumberHash: text().notNull(),
    accountName: text().notNull(), // from provider account resolve
    narration: text(),
    providerRecipientCode: text(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
    archivedAt: ts(),
  },
  (t) => [index("beneficiaries_user_idx").on(t.userId)],
);

// ---------------------------------------------------------------- split rules
export const splitRules = pgTable(
  "split_rules",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    name: text().notNull(),
    destinationType: destinationType().notNull(),
    walletId: uuid().references(() => wallets.id),
    beneficiaryId: uuid().references(() => beneficiaries.id),
    method: ruleMethod().notNull(),
    amountKobo: kobo(),
    percentBps: integer(),
    priority: smallint().notNull(),
    status: ruleStatus().default("draft").notNull(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
    deletedAt: ts(),
  },
  (t) => [
    index("split_rules_user_idx").on(t.userId),
    // One live rule per destination.
    uniqueIndex("split_rules_wallet_uq")
      .on(t.walletId)
      .where(sql`${t.deletedAt} is null`),
    uniqueIndex("split_rules_beneficiary_uq")
      .on(t.beneficiaryId)
      .where(sql`${t.deletedAt} is null`),
    check(
      "split_rules_destination_ck",
      sql`(${t.destinationType} = 'wallet' and ${t.walletId} is not null and ${t.beneficiaryId} is null)
       or (${t.destinationType} = 'beneficiary' and ${t.beneficiaryId} is not null and ${t.walletId} is null)`,
    ),
    check(
      "split_rules_method_ck",
      sql`(${t.method} = 'fixed' and ${t.amountKobo} > 0 and ${t.percentBps} is null)
       or (${t.method} = 'percentage' and ${t.percentBps} between 1 and 10000 and ${t.amountKobo} is null)`,
    ),
    check("split_rules_priority_ck", sql`${t.priority} between 1 and 10`),
  ],
);

// ---------------------------------------------------------------- pay-ins & executions
export const salaryPayments = pgTable(
  "salary_payments",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    virtualAccountId: uuid().references(() => virtualAccounts.id),
    amountKobo: kobo().notNull(),
    currency: currency(),
    provider: text().notNull(),
    providerReference: text().notNull().unique(),
    status: salaryPaymentStatus().default("confirmed").notNull(),
    cycleKey: text().notNull(), // e.g. "2026-12" in the user's timezone
    isTest: boolean().default(false).notNull(),
    initiatedByAdminId: uuid().references(() => users.id),
    receivedAt: ts().notNull(),
    confirmedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    index("salary_payments_user_idx").on(t.userId, t.receivedAt),
    check("salary_payments_amount_ck", sql`${t.amountKobo} > 0`),
  ],
);

export const splitExecutions = pgTable(
  "split_executions",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    trigger: executionTrigger().notNull(),
    salaryPaymentId: uuid().references(() => salaryPayments.id),
    cycleKey: text().notNull(),
    baseAmountKobo: kobo().notNull(),
    availableAtStartKobo: kobo().notNull(),
    totalToWalletsKobo: kobo()
      .default(sql`0`)
      .notNull(),
    totalToBeneficiariesKobo: kobo()
      .default(sql`0`)
      .notNull(),
    remainingKobo: kobo().notNull(),
    status: executionStatus().default("pending").notNull(),
    reference: text().notNull().unique(),
    idempotencyKey: text().notNull(),
    startedAt: ts().defaultNow().notNull(),
    completedAt: ts(),
  },
  (t) => [
    index("split_executions_user_idx").on(t.userId, t.startedAt),
    uniqueIndex("split_executions_idem_uq").on(t.userId, t.idempotencyKey),
    // A salary payment is split at most once, whatever triggered it (no double runs).
    uniqueIndex("split_executions_salary_uq")
      .on(t.salaryPaymentId)
      .where(sql`${t.salaryPaymentId} is not null`),
  ],
);

export const splitAllocations = pgTable(
  "split_allocations",
  {
    id: id(),
    executionId: uuid()
      .notNull()
      .references(() => splitExecutions.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    ruleId: uuid().references(() => splitRules.id),
    // Snapshot of the rule at execution time, so history survives edits/deletes.
    ruleName: text().notNull(),
    destinationType: destinationType().notNull(),
    walletId: uuid().references(() => wallets.id),
    beneficiaryId: uuid().references(() => beneficiaries.id),
    destinationName: text().notNull(),
    method: ruleMethod().notNull(),
    amountKobo: kobo(),
    percentBps: integer(),
    priority: smallint().notNull(),
    executionOrder: smallint().notNull(),
    requestedKobo: kobo().notNull(),
    allocatedKobo: kobo().notNull(),
    availableBeforeKobo: kobo().notNull(),
    status: allocationStatus().notNull(),
    skipReason: text(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    index("split_allocations_execution_idx").on(t.executionId),
    check(
      "split_allocations_amount_ck",
      sql`${t.allocatedKobo} = 0 or ${t.allocatedKobo} = ${t.requestedKobo}`,
    ),
  ],
);

export const transfers = pgTable(
  "transfers",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    beneficiaryId: uuid()
      .notNull()
      .references(() => beneficiaries.id),
    allocationId: uuid().references(() => splitAllocations.id),
    amountKobo: kobo().notNull(),
    currency: currency(),
    reference: text().notNull().unique(), // = idempotency key sent to the provider
    providerTransferCode: text(),
    status: transferStatus().default("pending").notNull(),
    failureReason: text(),
    attempts: smallint().default(0).notNull(),
    lastAttemptAt: ts(),
    nextRetryAt: ts(),
    finalizedAt: ts(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    index("transfers_user_idx").on(t.userId, t.createdAt),
    index("transfers_status_idx").on(t.status, t.nextRetryAt),
    check("transfers_amount_ck", sql`${t.amountKobo} > 0`),
  ],
);

export const transferAttempts = pgTable(
  "transfer_attempts",
  {
    id: id(),
    transferId: uuid()
      .notNull()
      .references(() => transfers.id),
    attemptNo: smallint().notNull(),
    action: text().notNull(), // "initiate" | "verify"
    requestAt: ts().defaultNow().notNull(),
    responseStatus: text(),
    providerStatus: text(),
    error: text(), // sanitised
  },
  (t) => [index("transfer_attempts_transfer_idx").on(t.transferId)],
);

// ---------------------------------------------------------------- double-entry ledger
export const ledgerAccounts = pgTable(
  "ledger_accounts",
  {
    id: id(),
    ownerUserId: uuid().references(() => users.id),
    type: ledgerAccountType().notNull(),
    walletId: uuid().references(() => wallets.id),
    currency: currency(),
    normalBalance: entryDirection().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("ledger_accounts_user_salary_uq")
      .on(t.ownerUserId)
      .where(sql`${t.type} = 'user_salary'`),
    uniqueIndex("ledger_accounts_wallet_uq")
      .on(t.walletId)
      .where(sql`${t.walletId} is not null`),
    uniqueIndex("ledger_accounts_platform_uq")
      .on(t.type, t.currency)
      .where(sql`${t.ownerUserId} is null`),
    check(
      "ledger_accounts_shape_ck",
      sql`(${t.type} = 'user_salary' and ${t.ownerUserId} is not null and ${t.walletId} is null)
       or (${t.type} = 'user_wallet' and ${t.ownerUserId} is not null and ${t.walletId} is not null)
       or (${t.type} not in ('user_salary','user_wallet') and ${t.ownerUserId} is null and ${t.walletId} is null)`,
    ),
  ],
);

export const ledgerTransactions = pgTable(
  "ledger_transactions",
  {
    id: id(),
    reference: text().notNull().unique(),
    kind: ledgerTxnKind().notNull(),
    userId: uuid().references(() => users.id),
    executionId: uuid().references(() => splitExecutions.id),
    allocationId: uuid().references(() => splitAllocations.id),
    transferId: uuid().references(() => transfers.id),
    salaryPaymentId: uuid().references(() => salaryPayments.id),
    reversesTxnId: uuid(),
    description: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("ledger_transactions_user_idx").on(t.userId, t.createdAt)],
);

export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: id(),
    txnId: uuid()
      .notNull()
      .references(() => ledgerTransactions.id),
    accountId: uuid()
      .notNull()
      .references(() => ledgerAccounts.id),
    direction: entryDirection().notNull(),
    amountKobo: kobo().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("ledger_entries_txn_idx").on(t.txnId),
    index("ledger_entries_account_idx").on(t.accountId),
    check("ledger_entries_amount_ck", sql`${t.amountKobo} > 0`),
  ],
);

// ---------------------------------------------------------------- integration plumbing
export const webhookEvents = pgTable("webhook_events", {
  id: id(),
  provider: text().notNull(),
  eventKey: text().notNull().unique(),
  eventType: text().notNull(),
  payload: jsonb(), // PII-stripped
  signatureValid: boolean().notNull(),
  receivedAt: createdAt(),
  processedAt: ts(),
  error: text(),
});

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    key: text().notNull(),
    route: text().notNull(),
    requestHash: text().notNull(),
    responseStatus: smallint(),
    responseJson: jsonb(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("idempotency_keys_uq").on(t.userId, t.route, t.key)],
);

// ---------------------------------------------------------------- notifications
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    type: text().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    link: text(),
    dedupeKey: text().notNull().unique(),
    emailSentAt: ts(),
    readAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    channel: notificationChannel().notNull(),
    eventType: text().notNull(),
    enabled: boolean().notNull(),
    updatedAt: createdAt(),
  },
  (t) => [uniqueIndex("notification_prefs_uq").on(t.userId, t.channel, t.eventType)],
);

// ---------------------------------------------------------------- security
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    actorUserId: uuid(),
    actorRole: text().notNull(), // user | admin | system
    action: text().notNull(),
    targetType: text(),
    targetId: text(),
    metadata: jsonb(), // never PII
    ip: text(),
    userAgent: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_logs_actor_idx").on(t.actorUserId, t.createdAt),
    index("audit_logs_created_idx").on(t.createdAt),
  ],
);

export const loginEvents = pgTable(
  "login_events",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    ipHash: text().notNull(),
    userAgent: text(),
    createdAt: createdAt(),
  },
  (t) => [index("login_events_user_idx").on(t.userId, t.createdAt)],
);

// ---------------------------------------------------------------- admin & reconciliation
export const adminPayinRuns = pgTable(
  "admin_payin_runs",
  {
    id: id(),
    adminId: uuid()
      .notNull()
      .references(() => users.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    amountKobo: kobo().notNull(),
    salaryPaymentId: uuid().references(() => salaryPayments.id),
    executionId: uuid().references(() => splitExecutions.id),
    providerReference: text().notNull().unique(),
    status: text().notNull(), // submitted | confirmed | failed
    error: text(),
    createdAt: createdAt(),
    completedAt: ts(),
  },
  (t) => [check("admin_payin_amount_ck", sql`${t.amountKobo} > 0`)],
);

export const reconciliationRuns = pgTable("reconciliation_runs", {
  id: id(),
  windowStart: ts().notNull(),
  windowEnd: ts().notNull(),
  checkedCount: integer().default(0).notNull(),
  issueCount: integer().default(0).notNull(),
  status: text().default("running").notNull(),
  triggeredBy: text().notNull(), // cron | admin:<id>
  startedAt: createdAt(),
  finishedAt: ts(),
});

export const reconciliationIssues = pgTable(
  "reconciliation_issues",
  {
    id: id(),
    runId: uuid()
      .notNull()
      .references(() => reconciliationRuns.id),
    type: reconciliationIssueType().notNull(),
    entity: text().notNull(), // salary_payment | transfer
    reference: text().notNull(),
    localValue: jsonb(),
    providerValue: jsonb(),
    resolvedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("reconciliation_issue_open_uq")
      .on(t.type, t.reference)
      .where(sql`${t.resolvedAt} is null`),
  ],
);
