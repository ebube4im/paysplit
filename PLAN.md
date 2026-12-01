# PaySplit — Implementation Plan (for a Claude Code build agent)

> **How to use this file.** Put it at the root of a new repo as `PLAN.md` and tell the agent:
> *"Read PLAN.md fully. Build PaySplit phase by phase in the order given. After each phase, run the
> tests, commit, and tick the matching boxes in §14 (Requirement Traceability)."*
>
> Sources this plan is built from: the Full-Stack Role Brief, the PaySplit Project Scope (v0.1), the
> PaySplit PRD (v1.2, FR-01 … FR-33), the Figma file, and the assessment portal's deliverables
> checklist. Nothing here is optional unless marked **(bonus)** or **(should-have)**.

---

## 0. The assignment in one paragraph

Build **PaySplit** end to end (web app + backend + real sandbox integrations), deployed on free hosting.
A user signs up, verifies email, completes **Nigerian KYC (BVN or NIN + liveness)**, gets a
**dedicated virtual collection account** (payment sandbox), creates **Wallets** (internal savings
buckets) and **Beneficiaries** (external bank accounts), defines **split rules** (fixed amount or
percentage, with priority, one rule per destination). When a **salary pay-in** is confirmed by the
provider webhook, PaySplit **automatically splits** it (and supports **Run Now**), moving money to
wallets (internal ledger) and **sending sandbox transfers** to beneficiaries — with a **double-entry
ledger**, **idempotent transfers**, **no double runs**, **reconciliation**, **notifications/email**,
**receipts/statements (CSV + PDF)**, an **audit log**, and a separate **Admin portal** that can view
users and **initiate test salary pay-ins**.

**What is really graded** (Scope §5, §13): money correctness, double-entry ledger, scheduling with no
duplicate runs, idempotency/retries, reconciliation, security, provider-agnostic architecture
(ports & adapters), tests, docs, and the **tool-choice writeup**. "Smaller, correct, well-built" beats
"large and broken".

**Deliverables (portal checklist):**
1. Public GitHub repo with a clear README (setup, how to run, approach overview).
2. Live URL on a free host.
3. 3–5 min demo video.
4. **Tool-choice writeup (required)** — every tool/sandbox/platform/language/framework + why.

---

## 1. Recommended stack (free tier, fastest to ship, easiest to deploy)

| Concern | Choice | Why (use this reasoning in the writeup) |
|---|---|---|
| Language | **TypeScript** everywhere | One language front+back, shared Zod schemas & types, fewer integration bugs. |
| App framework | **Next.js 15 (App Router)** — one deployable: UI + `/api/v1/*` route handlers | Full-stack in one repo/one deploy; first-class on Vercel; server components keep secrets server-side. |
| Hosting | **Vercel (Hobby)** | Free, zero-config Next.js deploys, preview URLs, env-var management, cron jobs. |
| Database | **Supabase Postgres (free)** | Real Postgres: transactions, row locks, unique constraints, advisory locks — exactly what a ledger needs. |
| Auth (real provider) | **Supabase Auth** (email+password, email verification, password reset, TOTP MFA) | Brief requires auth wired to a real provider; Supabase gives verify/reset/MFA free; same project as DB. |
| ORM / migrations | **Drizzle ORM + drizzle-kit** | SQL-close, typed, supports `SELECT … FOR UPDATE`, raw SQL for triggers/constraints. |
| Payments (pay-in, DVA, transfers) | **Paystack (test mode)** — Dedicated Virtual Accounts, Transfer Recipients, Transfers, Bank list, Account resolve, Webhooks | Nigerian rail, suggested by the brief, true test mode, DVA = "dedicated collection account". |
| Payments fallback | **Flutterwave (test mode)** virtual account numbers + transfers | Use only if DVA isn't enabled on your Paystack test account (see Phase 0 spike). |
| KYC (Nigeria) | **Dojah (sandbox)** — BVN lookup, NIN lookup, liveness/selfie check (API or EasyOnboard widget) + webhook | Suggested by the brief; free sandbox with test BVN/NIN; covers identity + liveness. |
| Email | **Brevo (free, 300/day)** via SMTP/API — used for both Supabase Auth emails (custom SMTP) and app transactional emails | Supabase's built-in mailer only delivers to project team members, and Resend without a verified domain only delivers to your own address — Brevo with a verified single sender can email any reviewer. |
| Rate limiting | **Upstash Redis (free)** + `@upstash/ratelimit` | Serverless-friendly rate limiting for auth & sensitive endpoints. |
| Scheduler | **Vercel Cron** (Hobby = daily) → `/api/cron/*` protected by `CRON_SECRET` + **GitHub Actions scheduled workflow** (every 15 min) hitting the reconcile endpoint (optional) | Real split trigger is the webhook; cron is the safety net (missed runs, pending-transfer reconciliation, "upcoming split" reminders, monthly summary). |
| UI | **Tailwind CSS + shadcn/ui (Radix)** + **lucide-react** icons | Fast to match Figma; Radix primitives are accessible (WCAG 2.2 AA help). |
| Forms/validation | **react-hook-form + Zod** (shared schemas client & server) | Same validation on both sides; server is authoritative. |
| Data fetching | **TanStack Query** (client) + server components | Caching, loading/error states for free. |
| Charts | **Recharts** | Dashboard cash-flow bar chart and partition donut in Figma. |
| PDF / CSV | **@react-pdf/renderer** (receipts, statements) + hand-rolled CSV | Pure JS, runs on Vercel functions. |
| API docs | **zod-to-openapi** → `/api/openapi.json` + **Scalar** UI at `/api/docs` | Scope requires OpenAPI; generated from the same Zod schemas so it never drifts. |
| Logging / errors | **pino** (structured, with PII redaction) + **Sentry (free)** + `/api/health` | Observability requirement. |
| Tests | **Vitest** (unit + integration against a test DB), **fast-check** (property tests for money), **Playwright** + **@axe-core/playwright** (e2e + a11y) | "Meaningful automated tests" requirement. |
| CI | **GitHub Actions** — typecheck, lint, test on PRs | Free, proves quality. |

**Alternative (only if you prefer a separate API):** NestJS API on Render + Vite React on Vercel.
Rejected for the timebox: two deploys, Render free tier sleeps (≈50 s cold start delays webhooks).

---

## 2. Architecture

```
apps (single Next.js app)
└── src/
    ├── app/                         # UI routes (App Router)
    │   ├── (auth)/                  # sign-up, sign-in, verify-email, forgot/reset password
    │   ├── (onboarding)/            # profile (country+phone), KYC, liveness, setup checklist
    │   ├── (app)/                   # dashboard, transactions, destinations (wallets+beneficiaries), split-rules, settings, notifications
    │   ├── admin/                   # SEPARATE admin portal: login, forgot pw, overview, users, salary txns, pay-in runs, reconciliation, settings
    │   └── api/
    │       ├── v1/…                 # REST API (documented in OpenAPI)
    │       ├── webhooks/paystack    # payments webhooks
    │       ├── webhooks/dojah       # KYC webhooks
    │       ├── cron/…               # scheduler endpoints (CRON_SECRET)
    │       ├── health
    │       ├── openapi.json, docs
    ├── server/
    │   ├── core/                    # VENDOR-INDEPENDENT. Never imports a provider SDK.
    │   │   ├── money.ts             # Kobo (bigint), formatting, percent-in-basis-points math
    │   │   ├── split-engine.ts      # pure allocation function
    │   │   ├── ledger.ts            # double-entry posting + balance queries
    │   │   ├── executions.ts        # orchestrates a split run (auto / manual)
    │   │   ├── transfers.ts         # idempotent transfer lifecycle + retries
    │   │   ├── reconciliation.ts
    │   │   ├── scheduler.ts         # next expected date, missed-run detection, cycle keys
    │   │   ├── eligibility.ts       # KYC gating + tier limits
    │   │   └── notifications.ts     # event → in-app + email (idempotent)
    │   ├── ports/                   # interfaces
    │   │   ├── PaymentProvider.ts   # createVirtualAccount, resolveAccount, listBanks, createRecipient, transfer, verifyTransfer, listTransactions, parseWebhook
    │   │   ├── VerificationProvider.ts # startKyc, submitIdentity, startLiveness, getStatus, parseWebhook
    │   │   └── EmailProvider.ts
    │   ├── adapters/
    │   │   ├── paystack/            # PaymentProvider impl
    │   │   ├── dojah/               # VerificationProvider impl (Nigeria)
    │   │   ├── international-kyc/   # stub adapter + config (fields per jurisdiction), documented as extension point
    │   │   └── brevo/
    │   ├── region-router.ts         # picks KYC/payment adapter by user country
    │   ├── db/ (schema.ts, migrations/, seed.ts)
    │   ├── auth/ (session, requireUser, requireAdmin)
    │   ├── security/ (rate-limit, crypto for PII, audit)
    │   └── services/                # thin app services used by route handlers (authz scoping by userId)
    └── shared/ (zod schemas, DTO types, status enums)
```

**Normalized status sets (Scope App. B / PRD FR-05):**
- KYC: `not_started | in_progress | pending_review | action_required | approved | rejected | reverification_required`
- Transfer/transaction: `pending | success | failed | retrying | reversed` (+ internal `unknown` while a timeout is being reconciled, displayed as "Pending")
- Split execution: `pending | successful | partially_completed | failed`
- Allocation: `pending | success | failed | skipped_insufficient_funds | skipped_ineligible`
- Rule: `draft | active | paused` (+ soft-deleted)
- Virtual account: `not_requested | pending | active | failed`

---

## 3. Data model (Postgres via Drizzle)

All money = **`bigint` kobo** + `currency char(3) default 'NGN'`. Percentages = **basis points int** (10% = 1000, 12.5% = 1250). All timestamps `timestamptz`. UUID PKs. Every user-owned table has `user_id` and every query is scoped by it.

| Table | Key columns / constraints |
|---|---|
| `users` | id (= Supabase auth uid), email, first_name, last_name, role (`user`/`admin`), country, phone_e164, timezone (default `Africa/Lagos`), expected_salary_day (1–31, nullable), email_verified_at, created_at, closed_at |
| `kyc_verifications` | user_id, provider, method (`bvn`/`nin`/intl doc), id_number_encrypted, id_number_last4, id_number_hash, identity_status, liveness_status, overall_status, provider_reference, failure_reason, tier, timestamps. Unique(provider, provider_reference) |
| `virtual_accounts` | user_id **unique**, provider, provider_customer_code, account_number, account_name, bank_name, status, raw_metadata(jsonb, no PII) |
| `wallets` | user_id, name, category enum(Savings, Emergency, Rent, Bills, Education, Travel, Investment, Other), target_kobo nullable, description, archived_at, ledger_account_id |
| `beneficiaries` | user_id, name, category enum(Family, Personal, Rent, Utilities, Education, Bills, Other), bank_code, bank_name, account_number_encrypted, account_number_last4, account_name (from resolve), narration, provider_recipient_code, archived_at |
| `split_rules` | user_id, name, destination_type (`wallet`/`beneficiary`), wallet_id / beneficiary_id (CHECK exactly one), method (`fixed`/`percentage`), amount_kobo or percent_bps (CHECK matches method), priority int 1–10, status, created_at, deleted_at. **Partial unique index on (wallet_id) and on (beneficiary_id) WHERE deleted_at IS NULL** → one rule per destination |
| `salary_payments` | user_id, virtual_account_id, amount_kobo, provider, **provider_reference UNIQUE**, status (`pending`/`confirmed`/`reversed`), received_at, confirmed_at, cycle_key (e.g. `2026-12` in user TZ), is_test, initiated_by_admin_id nullable |
| `split_executions` | user_id, trigger (`automatic`/`manual`/`admin_payin`), salary_payment_id nullable, cycle_key, base_amount_kobo (percent base), available_at_start_kobo, total_to_wallets_kobo, total_to_beneficiaries_kobo, remaining_kobo, status, reference **unique**, idempotency_key unique, started_at, completed_at. **UNIQUE(salary_payment_id) WHERE trigger='automatic'** → a salary payment can be auto-split once |
| `split_allocations` | execution_id, rule_id, **snapshot** of rule (name, destination, method, value, priority) so history survives edits/deletes, requested_kobo, allocated_kobo, available_before_kobo, status, skip_reason, transfer_id nullable, ledger_txn_id |
| `transfers` | user_id, beneficiary_id, allocation_id nullable, amount_kobo, **reference UNIQUE (= idempotency key sent to provider)**, provider_transfer_code, status, failure_reason, attempts, last_attempt_at, next_retry_at, finalized_at |
| `transfer_attempts` | transfer_id, attempt_no, request_at, response_status, provider_status, error (sanitized) |
| `ledger_accounts` | id, owner_user_id nullable, type (`user_salary`, `user_wallet`, `transfers_in_flight`, `provider_cash`, `external_payouts`, `fees`), wallet_id nullable, currency, normal_balance (`debit`/`credit`) |
| `ledger_transactions` | id, reference **unique**, kind (`salary_in`, `wallet_allocation`, `beneficiary_transfer_initiated`, `beneficiary_transfer_settled`, `beneficiary_transfer_reversed`, `wallet_to_salary`, `fee`, `reversal`), user_id, related ids (execution, allocation, transfer, salary_payment), description, created_at |
| `ledger_entries` | txn_id, account_id, direction (`debit`/`credit`), amount_kobo (>0). **Immutable** (trigger blocks UPDATE/DELETE). **Deferred constraint trigger: per txn Σdebits = Σcredits** |
| `webhook_events` | provider, event_key **UNIQUE** (provider event id or sha256 of raw body), event_type, payload (PII-stripped jsonb), signature_valid, processed_at, error |
| `notifications` | user_id, type, title, body, read_at, **dedupe_key UNIQUE**, created_at |
| `notification_preferences` | user_id, channel (`email`/`in_app`), event_type, enabled (mandatory types not toggleable) |
| `audit_logs` | actor_user_id, actor_role, action, target_type, target_id, metadata (no PII), ip, user_agent, created_at. Append-only (trigger) |
| `login_events` | user_id, ip_hash, user_agent, created_at (for new-device alerts) |
| `idempotency_keys` | user_id, key, route, request_hash, response_json, created_at (for POST endpoints with `Idempotency-Key` header) |
| `admin_payin_runs` | admin_id, user_id, amount_kobo, salary_payment_id, provider_reference, status, created_at |
| `reconciliation_runs` / `reconciliation_issues` | run window, counts; issue type (`missing_locally`, `missing_at_provider`, `amount_mismatch`, `status_mismatch`), refs, resolved_at |

**Supabase RLS:** enable RLS on **all** tables with no permissive policies (deny-all to `anon`/`authenticated`). The app talks to Postgres only server-side via the pooled connection string; the browser never queries tables directly.

---

## 4. Money & split-engine rules (implement exactly; unit + property tests required)

1. **Representation:** `bigint` kobo end to end (DB, JSON as **string**, parse with Zod). No floats anywhere in money code. Display via `Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' })`.
2. **Percentage base** = the **original confirmed salary amount** of the payment being split (does not shrink after higher-priority rules) — FR-15.
   For **Run Now** without a specific salary payment, base = the latest confirmed salary payment that still has unallocated funds; document this.
3. **Rounding:** `requested = floor(base_kobo * bps / 10000)` (round **down**, never exceeding funds). Sub-kobo remainder stays in the salary account. Document it in README.
4. **Order:** ascending priority (1 = highest … 10 = lowest); ties → earlier `created_at` first; then id for total determinism.
5. **Available funds:** start = salary account ledger balance − funds committed to in-flight transfers. For each rule in order: if `requested ≤ remaining` → allocate full amount; else **skip** (`Skipped — Insufficient Funds`, record requested & available) and **continue** to the next rule. **Never partially fund.** (FR-19)
6. **Pending/failed allocations do not count as successful.** A failed transfer reverses its ledger hold back to the salary account.
7. **Remainder stays in the salary account**; never auto-moved.
8. **Validation on rule save:** fixed > 0; 0 < percent ≤ 100% (bps 1–10000); priority 1–10; one rule per destination; warn (not block) if Σfixed + Σ(percent × expected salary) exceeds the user's last salary ("rejects over-allocation" → block **activation** when the sum of active percentages > 100%; fixed amounts are guarded at runtime by rule 5).
9. **Execution status:** `successful` (all applicable allocations succeeded), `partially_completed` (≥1 success and ≥1 skipped/failed), `failed` (none succeeded), `pending` (any transfer awaiting confirmation; recompute when webhooks arrive).
10. **Invariants to test (fast-check):** Σallocated ≤ available; allocated + remaining = available; every allocation is either 0 (skipped) or exactly requested; deterministic output for identical input; ledger Σdebits = Σcredits for every txn; balances never negative.

The engine is a **pure function**: `computeAllocations({ baseKobo, availableKobo, rules }) → { allocations[], remainingKobo }`. No DB, no provider.

---

## 5. Double-entry ledger postings

Accounts per user: `user_salary` (liability, the collection account), one `user_wallet` per wallet (liability). Platform: `provider_cash` (asset — money held at Paystack), `transfers_in_flight` (liability/clearing), `fees` (if any).

| Event | Debit | Credit |
|---|---|---|
| Salary confirmed (webhook) | provider_cash | user_salary |
| Allocation to wallet | user_salary | user_wallet |
| Beneficiary transfer initiated | user_salary | transfers_in_flight |
| Transfer success (webhook / verify) | transfers_in_flight | provider_cash |
| Transfer failed / reversed | transfers_in_flight | user_salary (reversal txn, original kept) |
| Wallet → salary account (should-have) | user_wallet | user_salary |

- Balances are **derived** by `SUM` over entries (a SQL view `account_balances`). Never stored-and-mutated.
- Every posting runs in **one DB transaction** with the business-state change (allocation row, transfer row, status) — no half-written states.
- Corrections are **new reversing transactions**, never edits.
- Dashboard "Salary Account Balance" = `user_salary` balance; "Total in Wallets" = Σ wallet balances; "Pending" = in-flight amounts shown separately.

---

## 6. Idempotency, concurrency, scheduling, reconciliation

**Webhooks (Paystack & Dojah):**
- Verify signature first (Paystack: HMAC-SHA512 of raw body with secret key vs `x-paystack-signature`; reject otherwise). Read the **raw** body in the route handler.
- Insert into `webhook_events` with unique `event_key` → duplicate deliveries become no-ops. Return 200 fast.
- Handle out-of-order events: transfer status may only move forward (`pending → success|failed|reversed`; `success → reversed` allowed; never `success → pending`).

**Salary pay-in → automatic split (FR-07, FR-18):**
1. `charge.success` with channel `dedicated_nuban` → map `customer.customer_code` → user.
2. Insert `salary_payments` (unique provider_reference) + ledger `salary_in` in one txn. Duplicate → stop.
3. If user KYC approved & account eligible → run execution with `trigger='automatic'`, guarded by the partial unique index on `salary_payment_id` and `pg_advisory_xact_lock(hashtext(user_id))`.
4. If not eligible → funds stay in salary account; notify "salary received, split blocked: complete KYC".

**Run Now (manual):** `POST /api/v1/split-executions` with `Idempotency-Key` header. Shows a **preview** first (`POST /api/v1/split-executions/preview` — same engine, no writes). Takes the per-user advisory lock; only uses funds currently in `user_salary` not committed to in-flight transfers → cannot re-split the same money. Recorded with `trigger='manual'`.

**Transfers:**
- `reference = 'psx_' + allocation_id` (deterministic) passed to Paystack as the transfer `reference` → provider-side dedupe.
- Create recipient once per beneficiary (`provider_recipient_code` cached).
- On timeout/5xx → status `unknown` (shown as Pending). **Never blind-retry:** first `verifyTransfer(reference)`; only if provider says not found/failed → retry with **same reference**, exponential backoff, max 3 attempts, each in `transfer_attempts`. Then `failed` → reversal posting + "transfer failed" notification.
- Paystack test mode: disable "OTP for transfers" in dashboard settings so API transfers finalize.

**Scheduler (Vercel Cron daily, e.g. 07:00 Africa/Lagos = 06:00 UTC):** `/api/cron/daily`
- Missed-run handling: confirmed salary payments with no automatic execution (e.g. webhook processed while user was ineligible and has since been approved, or crash mid-run) → run them (unique index makes it safe).
- Reconcile pending/unknown transfers older than N minutes via `verifyTransfer`.
- "Upcoming split" reminder: users whose next expected salary date is in 2 days (dedupe key `upcoming:{user}:{cycle}`).
- "Salary awaited": expected date passed, no salary this cycle → in-app notice (no split!).
- On the 1st of month: monthly split summary email for last cycle.
- Optionally a GitHub Actions cron every 15 min calling `/api/cron/reconcile-transfers` with the secret.
- **Expected salary date never triggers a split** (FR-08). Next expected date = day `min(expected_day, lastDayOfMonth)` in the user's timezone.

**Reconciliation (Scope §5):** `/api/cron/reconcile` + admin button: pull Paystack transactions & transfers for a window, match by reference against `salary_payments`/`transfers`, write `reconciliation_issues` for mismatches, show them in Admin → Reconciliation, and email admin on new issues.

---

## 7. Integrations — concrete notes

### Paystack (test mode) — `PaystackPaymentAdapter`
- Customer: `POST /customer` (email, first/last name, phone).
- **Dedicated Virtual Account:** `POST /dedicated_account` with `preferred_bank: "test-bank"` in test mode. Store account_number/name/bank. Provision only **after KYC approval** (FR-07).
- **Pay-in simulation:** fund the test DVA from Paystack's demo bank app (test mode), and for the Admin pay-in flow see FR-32 below.
- Banks: `GET /bank?country=nigeria` (cache 24h). Account lookup: `GET /bank/resolve?account_number=&bank_code=` (shows account name for confirmation — FR-12).
- Recipient: `POST /transferrecipient` (type `nuban`). Transfer: `POST /transfer` (`source: balance`, `reference`). Verify: `GET /transfer/verify/:reference`.
- Webhooks: `charge.success`, `transfer.success`, `transfer.failed`, `transfer.reversed`, `dedicatedaccount.assign.success/failed`.
- **Phase 0 spike (do first, 20 min):** confirm DVA works on your test account. If Paystack refuses DVA in test, switch the adapter to **Flutterwave virtual accounts** (test mode) — the port makes this a one-file change. Record the decision in the writeup.

### Admin salary pay-in (FR-32) — must "exercise the provider event flow"
Preferred: trigger a real sandbox pay-in to the user's DVA if the provider exposes a test-funding API. If not available, implement `AdminPayIn` as: create the provider-side test transaction where possible, otherwise **build the exact webhook payload, sign it server-side with the test secret, and POST it through the same `/api/webhooks/paystack` handler** (same verification, same idempotency, same split path). Flag records `is_test=true`, record admin, amount, provider ref, timestamp, result; never show success until the webhook processing + split complete. Explain this honestly in the README/writeup.

### Dojah (sandbox) — `DojahVerificationAdapter`
- Identity: BVN lookup (`/api/v1/kyc/bvn` or `/bvn/full`) or NIN lookup (`/api/v1/kyc/nin`) with sandbox test numbers from Dojah docs (e.g. BVN `22222222222`, NIN `70123456789` — confirm in docs). Compare returned names/DOB to profile; mismatch → `action_required`.
- Liveness: Dojah liveness/selfie check (webcam capture via `getUserMedia` → base64 → liveness/selfie-verify endpoint) **or** the Dojah EasyOnboard widget with liveness enabled + webhook. Pending stays pending until provider result (FR-04).
- Overall `approved` only when identity **and** liveness passed → then provision DVA, notify + email "verification approved".
- Store BVN/NIN **encrypted (AES-256-GCM, key in env)** + last4 + hash; never log or return them in full.
- **International path:** implement `region-router` + a config of fields per country and a stub/second adapter (e.g. Didit or Stripe Identity test mode if time permits). Only the Nigeria adapter must be fully live.

### Supabase Auth
- Email+password sign-up storing first/last name in user metadata; mirror into `users` on first verified sign-in.
- Configure **custom SMTP = Brevo** so verification/reset emails reach any address.
- Redirect URLs for verify/reset to the Vercel domain. Password policy displayed and enforced (min 8, upper, lower, digit, symbol).
- MFA TOTP **(bonus)**. Sessions via `@supabase/ssr` httpOnly cookies; `middleware.ts` refreshes session and guards routes.
- Admin: same auth, `role='admin'` in `users`, seeded via script; `/admin/*` requires admin server-side; customers get 404/403 on admin routes and APIs.

### Brevo
- Transactional emails (react-email templates): welcome/verify (via Supabase), verification result, salary received, **receipt per successful disbursement**, failed-transfer alert, insufficient funds/partial split, upcoming split, new-login alert, monthly summary.
- Dedupe with the notification `dedupe_key`; respect optional preferences; mandatory security notices always sent. No full BVN/account numbers in emails.

---

## 8. API surface (`/api/v1`, all documented in OpenAPI)

Auth handled by Supabase client flows; server endpoints:
- `GET/PATCH /me` (profile, country, phone, timezone, expected_salary_day) · `GET /me/export` (data export JSON) · `POST /me/close`
- `GET /me/onboarding` (checklist state)
- `POST /kyc/start` · `POST /kyc/identity` (bvn|nin) · `POST /kyc/otp` (if provider requires) · `POST /kyc/liveness` · `GET /kyc/status`
- `GET /salary-account` · `POST /salary-account/provision` (eligibility-gated, idempotent)
- `GET/POST /wallets` · `GET/PATCH/DELETE /wallets/:id` · `GET /wallets/:id/activity` · `POST /wallets/:id/move-to-salary` (should-have, gated, Idempotency-Key)
- `GET /banks` · `POST /beneficiaries/resolve` · `GET/POST /beneficiaries` · `GET/PATCH/DELETE /beneficiaries/:id` · `GET /beneficiaries/:id/transfers`
- `GET/POST /split-rules` · `GET/PATCH/DELETE /split-rules/:id` · `POST /split-rules/:id/activate|pause|resume` · `PATCH /split-rules/reorder`
- `POST /split-executions/preview` · `POST /split-executions` (Run Now) · `GET /split-executions` · `GET /split-executions/:id`
- `GET /transactions?type&status&walletId&beneficiaryId&from&to&q&cursor` · `GET /transactions/:id` · `GET /transactions/:id/receipt.pdf`
- `GET /statements?from&to&format=csv|pdf`
- `GET /dashboard/summary?period=` 
- `GET /notifications` · `POST /notifications/:id/read` · `POST /notifications/read-all` · `GET/PUT /notification-preferences`
- Admin: `GET /admin/overview` · `GET /admin/users?q&status` · `GET /admin/users/:id` (profile, KYC, account, salary txns, wallets, beneficiaries masked, rules, executions) · `GET /admin/salary-transactions?user&from&to&status` · `GET /admin/salary-transactions/:id` · `POST /admin/payins` · `GET /admin/payins` · `GET /admin/payins/:id` · `GET /admin/reconciliation` · `POST /admin/reconciliation/run` · `GET /admin/audit-logs` · `GET/PATCH /admin/me`
- `POST /api/webhooks/paystack` · `POST /api/webhooks/dojah` · `GET /api/cron/*` · `GET /api/health`

**Independently testable API (required design):** the `/api/v1` routes must work without the web UI.
- `requireUser()` accepts **either** the Supabase session cookie (browser) **or** `Authorization: Bearer <supabase access token>` (Postman/curl/mobile). Add `scripts/get-token.ts` that signs in a test user and prints a token.
- Route handlers stay thin: parse with Zod → call a service in `server/services` → map to HTTP. Services are tested directly in Vitest without HTTP; handlers get a few HTTP-level tests.
- Ship `/api/openapi.json` + interactive docs at `/api/docs` (Scalar "Try it" with bearer auth), and export a **Postman/Bruno collection** to `docs/api/` generated from the OpenAPI file.
- Include a `docs/api/README.md` with curl examples for the main flow (create wallet → beneficiary → rule → preview → Run Now).

Conventions: Zod-validated bodies/queries; error shape `{ error: { code, message, fields? } }`; cursor pagination; `Idempotency-Key` required on money-moving POSTs; every handler calls `requireUser()`/`requireAdmin()` and scopes by `user_id`; restricted actions call `assertEligible(user, action)` (FR-06) — **backend-enforced, not just UI**.

---

## 9. Security checklist (graded)

- Secrets only in Vercel env vars; `.env.example` committed, `.env*` git-ignored; no `NEXT_PUBLIC_` secret ever (only Supabase URL + anon key are public).
- AuthZ: ownership checks on every resource; admin RBAC; IDOR tests.
- Webhook signature verification; cron endpoints require `Authorization: Bearer CRON_SECRET`.
- Rate limits (Upstash): sign-in, sign-up, resend verification, password reset, KYC submit, account resolve, Run Now, transfers, admin login.
- CSRF: mutations only via JSON `fetch` with `Origin` check + SameSite cookies.
- PII: BVN/NIN/account numbers encrypted at rest + masked in UI/API/admin; pino `redact` paths; Sentry `beforeSend` scrubbing; no PII in webhook_events payloads stored.
- Security headers (CSP, HSTS, X-Frame-Options) in `next.config`.
- Audit log for: sign-in/out, failed logins, MFA changes, profile/salary-date changes, KYC submissions/results, wallet/beneficiary/rule create/edit/delete/pause, Run Now, transfers, wallet→salary moves, admin logins, admin pay-ins, admin profile changes, data export, account closure.
- New-login alert: compare (ip_hash, UA) to `login_events`; email + in-app on new device.
- Tiered limits: unverified = no disbursement; verified tier = per-transfer and daily caps from config (e.g. ₦1,000,000 / ₦5,000,000) enforced in `eligibility.ts`.
- Sensitive changes (email, password, beneficiary bank details) require re-auth (password re-entry) and revalidation.

---

## 10. Screens to build (match Figma)

**Figma file structure** (page "Web App design" → section "User Flow"): Authentication · KYC · Setup Checklist · Dashboard · Transactions · My Wallet · Split Rules · Profile & Setting · Analytics; section "Section 3" (Admin): Admin Login · Admin Dashboard · Manage Users · Settings. Other pages: App Design (mobile — parity reference), Design Walkthrough, Landing Page, **Style Guide / Design system** (Colors, Buttons/Frames, Cards), Icons.

**Design tokens observed (confirm exact hex in Figma Dev Mode):** black `#000000`; whites `#FFFFFF`/`#F7F7F7`; accents red `#FF383C`, green `#34C759`, orange `#FF9538`; gray scale 950→50 (`#323232`, `#414141`, `#5F5F5F`, `#7A7A7A`, …); **primary blue scale** 950→50 (`#0F324A`, `#144362`, `#1F6493`, `#2986C4`, `#33A1F5`, `#5CB9F7`, `#85CAF9`, `#ADDCFB`, …). Clean sans-serif (Inter-like). Put them in `tailwind.config` as `primary-50…950`, `gray-50…950`, `success`, `danger`, `warning`.

**Top nav (desktop):** logo · Dashboard · Transactions · Destination · Split Rules · search · notifications bell · avatar menu (Profile & Settings, Sign out). Mobile: bottom/hamburger nav; tables collapse to card lists.

**Dashboard (from Figma):** dark hero banner with "Good Afternoon, {name}" + date, notification carousel card, **Export** and **Create Wallet** buttons; **Salary Account Balance** card (amount with show/hide eye, masked account number, "View Account Details" → modal with account name/number/bank + copy/share); KPI cards **Split Allocation** (with % of salary), **Total in Wallets** (active wallets count), **Expected Next Split Run** (date + status chip e.g. "Overdue"/"Awaiting salary"); **Salary Allocation & Split Cash Flow** bar chart (Wallets vs Beneficiaries, date-range picker); **Salary Partition** donut (salary remaining vs allocated, legend for wallets/beneficiaries); **Recent Activity & Splits** table with tabs All / Wallets / Beneficiaries + search; **Wallets** list with balances; **Run Now** CTA when eligible unallocated funds exist; setup/KYC prompt banner + **Setup Checklist** modal when onboarding incomplete; empty-state dashboard variant (₦0.00).

**Other screens:**
- Auth: sign up (first, last, email, password, confirm + live password rules), sign in, verify email (check inbox + resend with cooldown), forgot/reset password, (bonus) MFA.
- Onboarding: profile (country select, phone with country format via `libphonenumber-js`), KYC choose BVN/NIN → number → (code if required) → liveness intro + camera permission → result/pending; status page with next steps; Setup Checklist (email ✓, profile, KYC, salary account, expected salary date, first wallet, first beneficiary, first rule).
- Destination: tabs Wallets | Beneficiaries; create wallet modal (name, category, target optional, description, **Save** / **Save & Create Split Rule**); wallet detail (balance, target progress bar, total allocated, total moved back, pending, linked rule with Create/Reconfigure, activity, Move to Salary Account); create beneficiary (name, category, bank select, account no → resolved name confirm, narration, Save / Save & Create Rule); beneficiary detail (masked acct with reveal, linked rule, transfer history → transaction detail/receipt).
- Split Rules: list with filters All/Active/Paused/Draft, priority order (reorder), status chips, next expected split date, Run Now; rule builder (name, destination type, destination — preselected when coming from a destination; redirect to existing rule if one exists — method, value, priority, **review step**, explicit activate); rule detail with execution history; split history list (date, salary, to wallets, to beneficiaries, remaining, status) and execution detail breakdown (per rule requested/actual/priority/status/skip reason, links to txns).
- Transactions: filterable/searchable paginated table (type, status, wallet/beneficiary, date range), detail drawer/page (reference, type, amount, status, date, source, destination, rule/execution, provider ref, fees, failure reason), receipt download/share, statement download CSV/PDF for a period.
- Analytics (Figma section): simple charts of allocations over time — build if time permits **(should-have)**.
- Notifications: bell dropdown + page; mark read.
- Profile & Settings: profile, verification status, salary account details (copy), expected salary day, notification preferences (optional vs mandatory), security (change password, MFA, recent logins), data export, close account.
- Admin: login, forgot password, overview (total users, verified, unverified, total confirmed salary), users list (search, KYC status, eligibility for pay-in with reason when not eligible), user detail, salary transactions (platform-wide, filters), **pay-in flow** (select eligible user → review salary account + active rules → enter amount → confirm → live result: submitted vs confirmed amount, per-rule requested/allocated/status/skip reason, remaining, overall status), pay-in runs history + run detail, reconciliation issues, audit log, admin settings (first/last name, phone, password).

**Every screen:** default, loading (skeletons), empty, error (with retry), success toasts; provider-down banners; WCAG 2.2 AA (labels, focus rings, keyboard nav, contrast ≥ 4.5:1, `aria-live` for async status, target size ≥ 24px, no info by color alone — status chips have text).

**Empty states required (PRD §10.7):** no wallets · no beneficiaries · no rules · no salary yet · salary account provisioning pending · salary expected but not received · no transactions · KYC action required · provider temporarily unavailable · split pending/partial/failed · transfer pending/failed · no admin test runs.

---

## 11. Build phases (ordered by grading value — each phase leaves a working, deployable app)

> ⚠️ **Timebox note:** your portal screenshot showed **~4h 35m left (expires 1 Dec 2026, 9:37 AM)**. Late submissions are accepted but marked late. If you are racing the clock, do **Phases 0–6 + 10 (deploy, README, writeup)** first — that is a correct, well-built core slice — then continue. Tell the agent which mode you're in.

**Phase 0 — Accounts & spikes (you, in parallel with Phase 1)**
Create: GitHub repo (public), Vercel, Supabase project, Paystack (test), Dojah (sandbox), Brevo (verify a sender email), Upstash Redis, Sentry. Paste keys into `.env.local` and Vercel env. Spike: create a Paystack test DVA via curl; run a Dojah sandbox BVN lookup via curl.

**Phase 1 — Scaffold (agent)**
Next.js + TS strict + Tailwind + shadcn/ui + ESLint/Prettier; Drizzle + Supabase connection; Vitest; GitHub Actions CI; env validation with Zod (`src/env.ts`, fail fast); pino logger; Sentry; `/api/health`; design tokens from Figma; app shell + nav; deploy to Vercel immediately.

**Phase 2 — Core domain (no UI) + tests**
`money.ts`, `split-engine.ts`, ledger schema + posting functions + immutability & balance triggers, execution orchestrator (with a fake PaymentProvider for tests), eligibility. Unit + property tests. This is the heart of the grade — make it bulletproof.

**Phase 3 — Auth & onboarding**
Supabase Auth (sign-up, verify, sign-in, reset), Brevo SMTP, middleware guards, `users` mirror, profile (country/phone), setup checklist, rate limits, audit log, login events + new-login alert.

**Phase 4 — KYC (Dojah)**
Port + Dojah adapter + region router; BVN/NIN step; liveness step; webhook; status model & gating; encrypted PII; notifications "verification approved/rejected".

**Phase 5 — Salary account & pay-ins (Paystack)**
Port + Paystack adapter; DVA provisioning after KYC; account details UI (copy/share); expected salary day; webhook handler (signature, dedupe, salary_payments, ledger); "salary received" notification.

**Phase 6 — Wallets, beneficiaries, rules, execution, transfers**
Wallet CRUD + detail; banks + resolve + beneficiary CRUD + detail; rule builder/list/review/activate/pause/reorder; automatic split on webhook; Run Now (preview + confirm); Paystack transfers with idempotent references, retries, verify-before-retry, reversal postings; execution history & detail.

**Phase 7 — Dashboard, transactions, receipts, statements**
Dashboard summary endpoint + Figma dashboard (charts); transactions list/filters/search/detail; receipt PDF; statements CSV/PDF with totals that reconcile to ledger.

**Phase 8 — Notifications, scheduler, reconciliation**
In-app notifications + preferences; Brevo emails for all events; Vercel cron daily job (missed runs, reminders, salary-awaited, monthly summary, transfer reconciliation); reconciliation job + issues.

**Phase 9 — Admin portal**
Admin seed, login/forgot/settings, overview, users, user detail, salary transactions, pay-in flow + runs history, reconciliation view, audit log view.

**Phase 10 — Hardening & deliverables**
Wallet→salary move (should-have), data export, account close, MFA (bonus), analytics page, mobile responsiveness pass, a11y pass (axe in Playwright), Playwright e2e happy path, OpenAPI docs at `/api/docs`, security headers, README, `docs/TOOL_CHOICES.md`, `docs/ARCHITECTURE.md` (diagram + ledger postings + rounding policy + trade-offs), seed demo data, record demo video.

---

## 12. Testing plan (minimum)

- **Unit:** money math & formatting; split engine (fixed only, percent only, mixed, ties, exact-fit, over-allocation skip-and-continue, zero salary, 100% percent, rounding of odd amounts like ₦600,000.03 × 33.33%); next expected date (31st in Feb, timezones); status transitions (no regression).
- **Property (fast-check):** invariants listed in §4.10.
- **Integration (test DB):** salary webhook delivered twice → one salary_payment, one execution; concurrent Run Now ×5 → only one allocation set; transfer timeout → verify → retry same reference → single success; transfer failed → reversal → salary balance restored; ledger Σdebits=Σcredits across all txns; unverified user Run Now via direct API → 403; user A cannot read user B's wallet (IDOR) → 404; webhook bad signature → 401.
- **E2E (Playwright):** sign-up → verify (test hook) → KYC sandbox → DVA → create wallet + beneficiary + rules → admin pay-in → split result visible on dashboard & history → receipt download. Run axe on key pages.

---

## 13. README & writeup contents

**README.md:** what it is · live URL · demo video link · test accounts (demo user + admin; **sandbox values only**) · sandbox test data (BVN/NIN, Paystack test bank) · architecture diagram · ledger postings table · rounding & priority policy · idempotency/scheduling design · local setup (`pnpm i`, `.env.example`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm dev`, using `ngrok`/`cloudflared` for webhooks locally) · how to run tests · API docs link · known limitations & trade-offs (e.g. admin pay-in simulation, daily-only Hobby cron, international KYC adapter scope).

**docs/TOOL_CHOICES.md (required):** a table for every item in §1 with *what it's used for*, *why chosen*, *alternatives considered*, *free-tier limits/risks*. Include Claude Code as a development tool, and the sandbox accounts used.

**Demo video (3–5 min) script:** 0:00 intro & architecture (20s) → sign up/verify → KYC BVN + liveness → salary account → wallets/beneficiaries (account resolve) → rules with priorities (show one that will be skipped) → admin pay-in → split result (success + skipped + transfer pending→success) → dashboard, history, receipt PDF, statement CSV → show idempotency (replay webhook, nothing duplicates) & ledger balanced → notifications/email → wrap-up.

---

## 14. Requirement traceability (tick as you go — nothing may be left unticked without a note)

**Brief — core product**
- [ ] Sign up, sign in, manage account securely
- [x] KYC (NIN/BVN + liveness) gates disbursement; unverified users can configure but not disburse
- [ ] Dedicated collection account per user via payment sandbox; pay-in triggers split; no debit of external bank
- [x] Savings wallet, beneficiaries, rules by fixed and/or percentage
- [x] Automatic split on pay cycle + manual trigger; sends to beneficiaries, moves to savings
- [x] Balances, upcoming & past splits, per-transaction detail, receipts/statements
- [ ] Web app matches Figma: dashboard, rule builder, history, settings
- [ ] Real sandbox integrations for auth, KYC, payments (not mocked); free tools only

> Phases 4-6 + admin pay-in notes: Paystack test mode on this account has Dedicated NUBAN disabled and limits live-bank resolves, so PAYSTACK_SANDBOX_FALLBACKS=1 simulates ONLY those two refused steps (labelled 'simulated'); customers, banks, test-bank resolve, signed webhooks and the whole split/ledger path are real. DVA via Flutterwave is the documented alternative.
>
> Phase 3 notes: auth runs through our own /api/v1/auth routes (rate-limited, audited, new-device alerts); FR-01 and "sign up, sign in, manage account" get ticked once the live Supabase email flow (custom SMTP + templates) is confirmed end to end. Rate limiting is live for auth + profile; the remaining endpoints (KYC, resolve, Run Now, transfers, admin) get it as they land.
>
> Phase 2 notes: core ledger/engine/transfer guarantees are done and tested against real Postgres; webhook dedupe (FR-28) and API-level eligibility (FR-06) get ticked when their endpoints land in Phases 5–6.

**Brief — qualities:** [x] money accurate/rounding · [x] auditable ledger & balances · [x] safe retries, no double pay · [x] no double-run per cycle · [ ] secure (authN/Z, secrets, PII, validation) · [ ] in-app + email notifications · [ ] empty/loading/error states + accessibility

**Scope §5 hard parts:** [x] allocation engine · [x] integer minor units · [x] double-entry ledger (derived balances, immutable) · [x] scheduler + manual + missed runs + no dupes · [x] idempotency & webhooks · [x] reconciliation surfaced · [ ] security + audit

**Scope §6 cross-cutting:** [ ] notifications (verification result, split full/partial, transfer failed/retrying, insufficient funds, upcoming split, new login) · [ ] emails (welcome/verify, verification result, receipt per disbursement, failed transfer, monthly summary) · [x] receipts & statements CSV/PDF · [ ] audit log · [x] structured logs + Sentry + health *(Phase 1: pino w/ redaction, Sentry w/ PII scrubbing — activates when DSN set, `/api/health`)* · [ ] all UI states · [ ] WCAG 2.2 AA · [ ] currency formatting + TZ-aware scheduling · [ ] rate limiting · [ ] data export + privacy hygiene · [x] tests + README + OpenAPI

**Scope App. B:** [x] VerificationProvider port · [x] PaymentProvider port · [x] region router · [x] normalized models/statuses · [x] core never imports provider SDKs *(enforced by architecture.test.ts)* · [x] tiered limits

**PRD FRs:** [ ] FR-01 register + email verify · [x] FR-02 dashboard + resume onboarding · [x] FR-03 country + phone · [x] FR-04 BVN/NIN + liveness (+intl fields config) · [x] FR-05 status model · [x] FR-06 backend eligibility enforcement · [x] FR-07 DVA provisioning/display/copy/dedupe · [x] FR-08 expected salary day (1–31, last-day clamp, never triggers) · [x] FR-09 wallets (+target, Save / Save & Create Rule) · [ ] FR-10 wallet detail · [ ] FR-11 wallet→salary (should) · [x] FR-12 beneficiaries (+resolve) · [ ] FR-13 beneficiary detail · [x] FR-14 create rule · [x] FR-15 allocation & priority · [x] FR-16 review & activate · [x] FR-17 manage rules · [x] FR-18 auto + Run Now · [x] FR-19 insufficient funds & remainder · [x] FR-20 split history · [x] FR-21 dashboard · [x] FR-22 transaction history · [x] FR-23 detail, receipts, statements · [ ] FR-24 notification prefs + emails · [ ] FR-25 profile/salary account/settings · [ ] FR-26 data protection/access · [x] FR-27 ledger · [x] FR-28 duplicate prevention & failures · [x] FR-29 admin auth · [x] FR-30 admin users · [x] FR-31 admin salary txns & config · [x] FR-32 admin pay-in & runs · [ ] FR-33 admin settings

**Deliverables:** [x] public repo + README · [x] live URL *(https://paysplit-opal.vercel.app, auto-deploys from main)* · [ ] 3–5 min video · [x] tool-choice writeup

---

## 15. Initial setup commands (Windows PowerShell; pnpm)

```powershell
npm i -g pnpm
pnpm create next-app@latest paysplit --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-pnpm
cd paysplit
pnpm add drizzle-orm postgres @supabase/supabase-js @supabase/ssr zod react-hook-form @hookform/resolvers @tanstack/react-query recharts date-fns date-fns-tz libphonenumber-js pino @sentry/nextjs @upstash/ratelimit @upstash/redis @react-pdf/renderer @asteasolutions/zod-to-openapi @scalar/nextjs-api-reference @react-email/components nodemailer lucide-react
pnpm add -D drizzle-kit vitest @vitest/coverage-v8 fast-check @playwright/test @axe-core/playwright tsx dotenv @types/nodemailer
pnpm dlx shadcn@latest init
pnpm dlx shadcn@latest add button input label select dialog sheet table tabs badge card dropdown-menu toast form skeleton progress tooltip popover calendar
```

**`.env.example`**
```
DATABASE_URL=                 # Supabase pooled (port 6543, ?pgbouncer=true) – use prepare:false
DIRECT_DATABASE_URL=          # Supabase direct (5432) for migrations
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=    # server only
PAYSTACK_SECRET_KEY=sk_test_...
DOJAH_APP_ID=
DOJAH_SECRET_KEY=test_sk_...
DOJAH_BASE_URL=https://sandbox.dojah.io
DOJAH_WEBHOOK_SECRET=
BREVO_SMTP_HOST=smtp-relay.brevo.com
BREVO_SMTP_USER=
BREVO_SMTP_PASS=
EMAIL_FROM="PaySplit <your-verified-sender@example.com>"
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
PII_ENCRYPTION_KEY=           # 32-byte base64
CRON_SECRET=
SENTRY_DSN=
APP_URL=https://<your-app>.vercel.app
ADMIN_SEED_EMAIL=
```

**Provider dashboard settings:** Paystack → Settings → API Keys & Webhooks: set test webhook URL `https://<app>.vercel.app/api/webhooks/paystack`; Preferences: disable OTP for transfers (test). Dojah → set webhook URL and (if using widget) create a widget with BVN/NIN + liveness. Supabase → Auth → URL config (site URL + redirect URLs), SMTP = Brevo, enable email confirmations, (bonus) MFA. Vercel → env vars for Production & Preview; `vercel.json` cron `{ "path": "/api/cron/daily", "schedule": "0 6 * * *" }`.

**Giving the agent the designs:** the agent can't log into Figma. Export the key frames (Dashboard, Split Rules, My Wallet, Transactions, KYC, Setup Checklist, Profile & Setting, Admin) as PNG into `design/` in the repo, or connect the Figma MCP server, and tell the agent to match them.

---

## 16. Rules for the build agent

1. Never use floating point for money; kobo `bigint` only. Amounts cross the API as strings.
2. Core (`server/core`) must not import any provider SDK or adapter.
3. Every money-moving path: one DB transaction + ledger posting + audit log + idempotency key.
4. Every restricted action is checked server-side (`assertEligible`).
5. Never log secrets or full BVN/NIN/account numbers.
6. Write tests with each core module before moving on; keep CI green.
7. Commit at the end of each phase with a descriptive message; keep the app deployable.
8. Prefer a smaller correct slice over a broad broken one; record any cut scope in README "Known limitations".
