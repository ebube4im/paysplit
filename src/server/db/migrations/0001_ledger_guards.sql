-- Ledger & audit guarantees enforced by the database itself (PLAN.md §3, §5, §9).
-- These hold even if application code has a bug.

-- 1. Ledger entries and transactions are immutable: corrections are new reversing transactions.
CREATE OR REPLACE FUNCTION ledger_block_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ledger rows are immutable (% on %)', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER ledger_entries_immutable
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_block_mutation();
--> statement-breakpoint
CREATE TRIGGER ledger_entries_no_truncate
  BEFORE TRUNCATE ON ledger_entries
  FOR EACH STATEMENT EXECUTE FUNCTION ledger_block_mutation();
--> statement-breakpoint
CREATE TRIGGER ledger_transactions_immutable
  BEFORE UPDATE OR DELETE ON ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION ledger_block_mutation();
--> statement-breakpoint
CREATE TRIGGER ledger_transactions_no_truncate
  BEFORE TRUNCATE ON ledger_transactions
  FOR EACH STATEMENT EXECUTE FUNCTION ledger_block_mutation();
--> statement-breakpoint

-- 2. Every ledger transaction balances (Σdebits = Σcredits), checked at COMMIT so the
--    entries of one transaction can be inserted one by one.
CREATE OR REPLACE FUNCTION ledger_check_balanced() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_debits  numeric;
  v_credits numeric;
BEGIN
  SELECT coalesce(sum(amount_kobo) FILTER (WHERE direction = 'debit'), 0),
         coalesce(sum(amount_kobo) FILTER (WHERE direction = 'credit'), 0)
    INTO v_debits, v_credits
    FROM ledger_entries
   WHERE txn_id = NEW.txn_id;
  IF v_debits <> v_credits THEN
    RAISE EXCEPTION 'ledger transaction % is unbalanced: debits=% credits=%',
      NEW.txn_id, v_debits, v_credits
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER ledger_entries_balanced
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_check_balanced();
--> statement-breakpoint

-- 3. Derived balances (never stored-and-mutated). Positive = balance on the account's normal side.
CREATE OR REPLACE VIEW account_balances AS
SELECT a.id            AS account_id,
       a.owner_user_id,
       a.type,
       a.wallet_id,
       a.currency,
       a.normal_balance,
       (coalesce(sum(CASE WHEN e.direction = 'debit' THEN e.amount_kobo ELSE -e.amount_kobo END), 0)
         * CASE WHEN a.normal_balance = 'debit' THEN 1 ELSE -1 END)::bigint AS balance_kobo
  FROM ledger_accounts a
  LEFT JOIN ledger_entries e ON e.account_id = a.id
 GROUP BY a.id;
--> statement-breakpoint

-- 4. User money (salary account, wallets) can never go negative. Checked at COMMIT.
CREATE OR REPLACE FUNCTION ledger_check_non_negative() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_type    ledger_account_type;
  v_normal  entry_direction;
  v_balance numeric;
BEGIN
  SELECT type, normal_balance INTO v_type, v_normal FROM ledger_accounts WHERE id = NEW.account_id;
  IF v_type IN ('user_salary', 'user_wallet') THEN
    SELECT coalesce(sum(CASE WHEN direction = v_normal THEN amount_kobo ELSE -amount_kobo END), 0)
      INTO v_balance
      FROM ledger_entries
     WHERE account_id = NEW.account_id;
    IF v_balance < 0 THEN
      RAISE EXCEPTION 'ledger account % (%) would go negative: %', NEW.account_id, v_type, v_balance
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER ledger_entries_non_negative
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_check_non_negative();
--> statement-breakpoint

-- 5. Audit log is append-only.
CREATE OR REPLACE FUNCTION audit_block_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only' USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_block_mutation();
--> statement-breakpoint

-- 6. Row Level Security: deny-all for Supabase's anon/authenticated roles. The app only
--    talks to Postgres server-side as the table owner, which bypasses RLS.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users','kyc_verifications','virtual_accounts','wallets','beneficiaries','split_rules',
    'salary_payments','split_executions','split_allocations','transfers','transfer_attempts',
    'ledger_accounts','ledger_transactions','ledger_entries','webhook_events','idempotency_keys',
    'notifications','notification_preferences','audit_logs','login_events','admin_payin_runs',
    'reconciliation_runs','reconciliation_issues'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
--> statement-breakpoint
-- The view runs with the caller's privileges so it cannot be used to bypass RLS.
ALTER VIEW account_balances SET (security_invoker = true);
