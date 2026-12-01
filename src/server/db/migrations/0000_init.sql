CREATE TYPE "public"."allocation_status" AS ENUM('pending', 'success', 'failed', 'skipped_insufficient_funds', 'skipped_ineligible', 'skipped_zero_amount');--> statement-breakpoint
CREATE TYPE "public"."beneficiary_category" AS ENUM('Family', 'Personal', 'Rent', 'Utilities', 'Education', 'Bills', 'Other');--> statement-breakpoint
CREATE TYPE "public"."destination_type" AS ENUM('wallet', 'beneficiary');--> statement-breakpoint
CREATE TYPE "public"."entry_direction" AS ENUM('debit', 'credit');--> statement-breakpoint
CREATE TYPE "public"."execution_status" AS ENUM('pending', 'successful', 'partially_completed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."execution_trigger" AS ENUM('automatic', 'manual', 'admin_payin');--> statement-breakpoint
CREATE TYPE "public"."kyc_check_status" AS ENUM('not_started', 'pending', 'passed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."kyc_method" AS ENUM('bvn', 'nin', 'intl_document');--> statement-breakpoint
CREATE TYPE "public"."kyc_status" AS ENUM('not_started', 'in_progress', 'pending_review', 'action_required', 'approved', 'rejected', 'reverification_required');--> statement-breakpoint
CREATE TYPE "public"."ledger_account_type" AS ENUM('user_salary', 'user_wallet', 'transfers_in_flight', 'provider_cash', 'external_payouts', 'fees');--> statement-breakpoint
CREATE TYPE "public"."ledger_txn_kind" AS ENUM('salary_in', 'wallet_allocation', 'beneficiary_transfer_initiated', 'beneficiary_transfer_settled', 'beneficiary_transfer_reversed', 'wallet_to_salary', 'fee', 'reversal');--> statement-breakpoint
CREATE TYPE "public"."notification_channel" AS ENUM('email', 'in_app');--> statement-breakpoint
CREATE TYPE "public"."reconciliation_issue_type" AS ENUM('missing_locally', 'missing_at_provider', 'amount_mismatch', 'status_mismatch');--> statement-breakpoint
CREATE TYPE "public"."rule_method" AS ENUM('fixed', 'percentage');--> statement-breakpoint
CREATE TYPE "public"."rule_status" AS ENUM('draft', 'active', 'paused');--> statement-breakpoint
CREATE TYPE "public"."salary_payment_status" AS ENUM('pending', 'confirmed', 'reversed');--> statement-breakpoint
CREATE TYPE "public"."transfer_status" AS ENUM('pending', 'unknown', 'retrying', 'success', 'failed', 'reversed');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('user', 'admin');--> statement-breakpoint
CREATE TYPE "public"."virtual_account_status" AS ENUM('not_requested', 'pending', 'active', 'failed');--> statement-breakpoint
CREATE TYPE "public"."wallet_category" AS ENUM('Savings', 'Emergency', 'Rent', 'Bills', 'Education', 'Travel', 'Investment', 'Other');--> statement-breakpoint
CREATE TABLE "admin_payin_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"amount_kobo" bigint NOT NULL,
	"salary_payment_id" uuid,
	"execution_id" uuid,
	"provider_reference" text NOT NULL,
	"status" text NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "admin_payin_runs_providerReference_unique" UNIQUE("provider_reference"),
	CONSTRAINT "admin_payin_amount_ck" CHECK ("admin_payin_runs"."amount_kobo" > 0)
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"metadata" jsonb,
	"ip" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "beneficiaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"category" "beneficiary_category" NOT NULL,
	"bank_code" text NOT NULL,
	"bank_name" text NOT NULL,
	"account_number_encrypted" text NOT NULL,
	"account_number_last4" text NOT NULL,
	"account_number_hash" text NOT NULL,
	"account_name" text NOT NULL,
	"narration" text,
	"provider_recipient_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"key" text NOT NULL,
	"route" text NOT NULL,
	"request_hash" text NOT NULL,
	"response_status" smallint,
	"response_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kyc_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"method" "kyc_method" NOT NULL,
	"id_number_encrypted" text,
	"id_number_last4" text,
	"id_number_hash" text,
	"identity_status" "kyc_check_status" DEFAULT 'not_started' NOT NULL,
	"liveness_status" "kyc_check_status" DEFAULT 'not_started' NOT NULL,
	"overall_status" "kyc_status" DEFAULT 'in_progress' NOT NULL,
	"provider_reference" text,
	"failure_reason" text,
	"tier" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ledger_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid,
	"type" "ledger_account_type" NOT NULL,
	"wallet_id" uuid,
	"currency" char(3) DEFAULT 'NGN' NOT NULL,
	"normal_balance" "entry_direction" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_accounts_shape_ck" CHECK (("ledger_accounts"."type" = 'user_salary' and "ledger_accounts"."owner_user_id" is not null and "ledger_accounts"."wallet_id" is null)
       or ("ledger_accounts"."type" = 'user_wallet' and "ledger_accounts"."owner_user_id" is not null and "ledger_accounts"."wallet_id" is not null)
       or ("ledger_accounts"."type" not in ('user_salary','user_wallet') and "ledger_accounts"."owner_user_id" is null and "ledger_accounts"."wallet_id" is null))
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"txn_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"direction" "entry_direction" NOT NULL,
	"amount_kobo" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_entries_amount_ck" CHECK ("ledger_entries"."amount_kobo" > 0)
);
--> statement-breakpoint
CREATE TABLE "ledger_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"kind" "ledger_txn_kind" NOT NULL,
	"user_id" uuid,
	"execution_id" uuid,
	"allocation_id" uuid,
	"transfer_id" uuid,
	"salary_payment_id" uuid,
	"reverses_txn_id" uuid,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_transactions_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
CREATE TABLE "login_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"ip_hash" text NOT NULL,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_preferences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"channel" "notification_channel" NOT NULL,
	"event_type" text NOT NULL,
	"enabled" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"link" text,
	"dedupe_key" text NOT NULL,
	"email_sent_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_dedupeKey_unique" UNIQUE("dedupe_key")
);
--> statement-breakpoint
CREATE TABLE "reconciliation_issues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"type" "reconciliation_issue_type" NOT NULL,
	"entity" text NOT NULL,
	"reference" text NOT NULL,
	"local_value" jsonb,
	"provider_value" jsonb,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reconciliation_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"window_end" timestamp with time zone NOT NULL,
	"checked_count" integer DEFAULT 0 NOT NULL,
	"issue_count" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"triggered_by" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "salary_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"virtual_account_id" uuid,
	"amount_kobo" bigint NOT NULL,
	"currency" char(3) DEFAULT 'NGN' NOT NULL,
	"provider" text NOT NULL,
	"provider_reference" text NOT NULL,
	"status" "salary_payment_status" DEFAULT 'confirmed' NOT NULL,
	"cycle_key" text NOT NULL,
	"is_test" boolean DEFAULT false NOT NULL,
	"initiated_by_admin_id" uuid,
	"received_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "salary_payments_providerReference_unique" UNIQUE("provider_reference"),
	CONSTRAINT "salary_payments_amount_ck" CHECK ("salary_payments"."amount_kobo" > 0)
);
--> statement-breakpoint
CREATE TABLE "split_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"execution_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"rule_id" uuid,
	"rule_name" text NOT NULL,
	"destination_type" "destination_type" NOT NULL,
	"wallet_id" uuid,
	"beneficiary_id" uuid,
	"destination_name" text NOT NULL,
	"method" "rule_method" NOT NULL,
	"amount_kobo" bigint,
	"percent_bps" integer,
	"priority" smallint NOT NULL,
	"execution_order" smallint NOT NULL,
	"requested_kobo" bigint NOT NULL,
	"allocated_kobo" bigint NOT NULL,
	"available_before_kobo" bigint NOT NULL,
	"status" "allocation_status" NOT NULL,
	"skip_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "split_allocations_amount_ck" CHECK ("split_allocations"."allocated_kobo" = 0 or "split_allocations"."allocated_kobo" = "split_allocations"."requested_kobo")
);
--> statement-breakpoint
CREATE TABLE "split_executions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"trigger" "execution_trigger" NOT NULL,
	"salary_payment_id" uuid,
	"cycle_key" text NOT NULL,
	"base_amount_kobo" bigint NOT NULL,
	"available_at_start_kobo" bigint NOT NULL,
	"total_to_wallets_kobo" bigint DEFAULT 0 NOT NULL,
	"total_to_beneficiaries_kobo" bigint DEFAULT 0 NOT NULL,
	"remaining_kobo" bigint NOT NULL,
	"status" "execution_status" DEFAULT 'pending' NOT NULL,
	"reference" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "split_executions_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
CREATE TABLE "split_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"destination_type" "destination_type" NOT NULL,
	"wallet_id" uuid,
	"beneficiary_id" uuid,
	"method" "rule_method" NOT NULL,
	"amount_kobo" bigint,
	"percent_bps" integer,
	"priority" smallint NOT NULL,
	"status" "rule_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "split_rules_destination_ck" CHECK (("split_rules"."destination_type" = 'wallet' and "split_rules"."wallet_id" is not null and "split_rules"."beneficiary_id" is null)
       or ("split_rules"."destination_type" = 'beneficiary' and "split_rules"."beneficiary_id" is not null and "split_rules"."wallet_id" is null)),
	CONSTRAINT "split_rules_method_ck" CHECK (("split_rules"."method" = 'fixed' and "split_rules"."amount_kobo" > 0 and "split_rules"."percent_bps" is null)
       or ("split_rules"."method" = 'percentage' and "split_rules"."percent_bps" between 1 and 10000 and "split_rules"."amount_kobo" is null)),
	CONSTRAINT "split_rules_priority_ck" CHECK ("split_rules"."priority" between 1 and 10)
);
--> statement-breakpoint
CREATE TABLE "transfer_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transfer_id" uuid NOT NULL,
	"attempt_no" smallint NOT NULL,
	"action" text NOT NULL,
	"request_at" timestamp with time zone DEFAULT now() NOT NULL,
	"response_status" text,
	"provider_status" text,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"beneficiary_id" uuid NOT NULL,
	"allocation_id" uuid,
	"amount_kobo" bigint NOT NULL,
	"currency" char(3) DEFAULT 'NGN' NOT NULL,
	"reference" text NOT NULL,
	"provider_transfer_code" text,
	"status" "transfer_status" DEFAULT 'pending' NOT NULL,
	"failure_reason" text,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"next_retry_at" timestamp with time zone,
	"finalized_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transfers_reference_unique" UNIQUE("reference"),
	CONSTRAINT "transfers_amount_ck" CHECK ("transfers"."amount_kobo" > 0)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"role" "user_role" DEFAULT 'user' NOT NULL,
	"country" char(2),
	"phone_e_164" text,
	"timezone" text DEFAULT 'Africa/Lagos' NOT NULL,
	"expected_salary_day" smallint,
	"kyc_status" "kyc_status" DEFAULT 'not_started' NOT NULL,
	"kyc_tier" smallint DEFAULT 0 NOT NULL,
	"email_verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "users_salary_day_ck" CHECK ("users"."expected_salary_day" between 1 and 31)
);
--> statement-breakpoint
CREATE TABLE "virtual_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_customer_code" text,
	"account_number" text,
	"account_name" text,
	"bank_name" text,
	"status" "virtual_account_status" DEFAULT 'not_requested' NOT NULL,
	"raw_metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "virtual_accounts_userId_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "wallets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"category" "wallet_category" NOT NULL,
	"target_kobo" bigint,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "wallets_target_ck" CHECK ("wallets"."target_kobo" is null or "wallets"."target_kobo" > 0)
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"event_key" text NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb,
	"signature_valid" boolean NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"error" text,
	CONSTRAINT "webhook_events_eventKey_unique" UNIQUE("event_key")
);
--> statement-breakpoint
ALTER TABLE "admin_payin_runs" ADD CONSTRAINT "admin_payin_runs_admin_id_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_payin_runs" ADD CONSTRAINT "admin_payin_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_payin_runs" ADD CONSTRAINT "admin_payin_runs_salary_payment_id_salary_payments_id_fk" FOREIGN KEY ("salary_payment_id") REFERENCES "public"."salary_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_payin_runs" ADD CONSTRAINT "admin_payin_runs_execution_id_split_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."split_executions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "beneficiaries" ADD CONSTRAINT "beneficiaries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kyc_verifications" ADD CONSTRAINT "kyc_verifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_txn_id_ledger_transactions_id_fk" FOREIGN KEY ("txn_id") REFERENCES "public"."ledger_transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_account_id_ledger_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ledger_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_execution_id_split_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."split_executions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_allocation_id_split_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."split_allocations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_transfer_id_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."transfers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_salary_payment_id_salary_payments_id_fk" FOREIGN KEY ("salary_payment_id") REFERENCES "public"."salary_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_events" ADD CONSTRAINT "login_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_issues" ADD CONSTRAINT "reconciliation_issues_run_id_reconciliation_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."reconciliation_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_virtual_account_id_virtual_accounts_id_fk" FOREIGN KEY ("virtual_account_id") REFERENCES "public"."virtual_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_initiated_by_admin_id_users_id_fk" FOREIGN KEY ("initiated_by_admin_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_allocations" ADD CONSTRAINT "split_allocations_execution_id_split_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."split_executions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_allocations" ADD CONSTRAINT "split_allocations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_allocations" ADD CONSTRAINT "split_allocations_rule_id_split_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."split_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_allocations" ADD CONSTRAINT "split_allocations_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_allocations" ADD CONSTRAINT "split_allocations_beneficiary_id_beneficiaries_id_fk" FOREIGN KEY ("beneficiary_id") REFERENCES "public"."beneficiaries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_executions" ADD CONSTRAINT "split_executions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_executions" ADD CONSTRAINT "split_executions_salary_payment_id_salary_payments_id_fk" FOREIGN KEY ("salary_payment_id") REFERENCES "public"."salary_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_rules" ADD CONSTRAINT "split_rules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_rules" ADD CONSTRAINT "split_rules_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_rules" ADD CONSTRAINT "split_rules_beneficiary_id_beneficiaries_id_fk" FOREIGN KEY ("beneficiary_id") REFERENCES "public"."beneficiaries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_attempts" ADD CONSTRAINT "transfer_attempts_transfer_id_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."transfers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_beneficiary_id_beneficiaries_id_fk" FOREIGN KEY ("beneficiary_id") REFERENCES "public"."beneficiaries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_allocation_id_split_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."split_allocations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "virtual_accounts" ADD CONSTRAINT "virtual_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_actor_idx" ON "audit_logs" USING btree ("actor_user_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_created_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "beneficiaries_user_idx" ON "beneficiaries" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idempotency_keys_uq" ON "idempotency_keys" USING btree ("user_id","route","key");--> statement-breakpoint
CREATE UNIQUE INDEX "kyc_provider_ref_uq" ON "kyc_verifications" USING btree ("provider","provider_reference");--> statement-breakpoint
CREATE INDEX "kyc_user_idx" ON "kyc_verifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_accounts_user_salary_uq" ON "ledger_accounts" USING btree ("owner_user_id") WHERE "ledger_accounts"."type" = 'user_salary';--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_accounts_wallet_uq" ON "ledger_accounts" USING btree ("wallet_id") WHERE "ledger_accounts"."wallet_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_accounts_platform_uq" ON "ledger_accounts" USING btree ("type","currency") WHERE "ledger_accounts"."owner_user_id" is null;--> statement-breakpoint
CREATE INDEX "ledger_entries_txn_idx" ON "ledger_entries" USING btree ("txn_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_account_idx" ON "ledger_entries" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "ledger_transactions_user_idx" ON "ledger_transactions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "login_events_user_idx" ON "login_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_prefs_uq" ON "notification_preferences" USING btree ("user_id","channel","event_type");--> statement-breakpoint
CREATE INDEX "notifications_user_idx" ON "notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "reconciliation_issue_open_uq" ON "reconciliation_issues" USING btree ("type","reference") WHERE "reconciliation_issues"."resolved_at" is null;--> statement-breakpoint
CREATE INDEX "salary_payments_user_idx" ON "salary_payments" USING btree ("user_id","received_at");--> statement-breakpoint
CREATE INDEX "split_allocations_execution_idx" ON "split_allocations" USING btree ("execution_id");--> statement-breakpoint
CREATE INDEX "split_executions_user_idx" ON "split_executions" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "split_executions_idem_uq" ON "split_executions" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "split_executions_salary_uq" ON "split_executions" USING btree ("salary_payment_id") WHERE "split_executions"."salary_payment_id" is not null;--> statement-breakpoint
CREATE INDEX "split_rules_user_idx" ON "split_rules" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "split_rules_wallet_uq" ON "split_rules" USING btree ("wallet_id") WHERE "split_rules"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "split_rules_beneficiary_uq" ON "split_rules" USING btree ("beneficiary_id") WHERE "split_rules"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "transfer_attempts_transfer_idx" ON "transfer_attempts" USING btree ("transfer_id");--> statement-breakpoint
CREATE INDEX "transfers_user_idx" ON "transfers" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "transfers_status_idx" ON "transfers" USING btree ("status","next_retry_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_uq" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "wallets_user_idx" ON "wallets" USING btree ("user_id");