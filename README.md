# PaySplit

PaySplit gives each verified user a dedicated salary account and **automatically splits every
salary the moment it arrives**: into savings wallets (internal ledger) and to beneficiary bank
accounts (provider transfers), by fixed amounts or percentages in priority order. It runs on a
**double-entry ledger** with **idempotent transfers**, **no double runs** and a full **audit log**.

- **Live app:** https://paysplit-opal.vercel.app (health: [`/api/health`](https://paysplit-opal.vercel.app/api/health))
- **Admin portal:** https://paysplit-opal.vercel.app/admin
- **API docs (interactive):** https://paysplit-opal.vercel.app/api/docs · spec: `/api/openapi.json`
- **Tool-choice writeup:** [docs/TOOL_CHOICES.md](docs/TOOL_CHOICES.md)
- **Requirement coverage + demo script:** [docs/DEMO_AND_REQUIREMENTS.md](docs/DEMO_AND_REQUIREMENTS.md)
- **Build plan and requirement traceability:** [PLAN.md](PLAN.md) §14

## Try it (sandbox values only)

| Step        | What to do                                                                    |
| ----------- | ----------------------------------------------------------------------------- |
| Sign up     | Create an account at `/sign-up` and click the verification link in your email |
| Profile     | Country **Nigeria**, any valid Nigerian mobile (e.g. `0803 123 4567`)         |
| KYC         | BVN **`22222222222`** or NIN **`70123456789`** (Dojah sandbox), then a selfie |
| Beneficiary | Bank **Paystack Test Bank (sandbox)**, account **`0000000000`**               |
| Salary      | An admin sends a **test salary pay-in** from `/admin` (see below)             |

To make an admin: sign up and verify a separate account, then
`pnpm tsx scripts/make-admin.ts <email>` and sign in at `/admin/sign-in`.

## How it works

```
Browser ──► Next.js (UI + /api/v1 route handlers)
               │  parse (Zod) → service (user-scoped) → core
               ▼
        server/core  (vendor-independent: money, split engine, ledger, executions,
               │      transfers, eligibility, scheduler, notifications)
               ▼ ports
   PaymentProvider ── Paystack adapter        VerificationProvider ── Dojah adapter
   EmailProvider ──── Brevo SMTP adapter      (region router picks KYC adapter by country)
               ▼
        Postgres (Supabase): ledger triggers, unique/partial indexes, advisory locks, RLS
```

`server/core` never imports a provider SDK, and an automated test enforces it
(`src/server/core/architecture.test.ts`).

### Money rules

- All amounts are integer **kobo** in `bigint` (API: strings). No floating point anywhere.
- Percentages are **basis points** (12.5% = 1250) of the **original salary amount**; they do
  not shrink as higher-priority rules are funded.
- Percent amounts are **rounded down** to the kobo; the sub-kobo remainder stays in the salary account.
- Rules run by priority (1 first), then creation time, then id. A rule that does not fit the
  remaining funds is **skipped (never partly funded)**, and lower-priority rules still run.
- What is not allocated **stays in the salary account**.

### Double-entry ledger

| Event                          | Debit               | Credit              |
| ------------------------------ | ------------------- | ------------------- |
| Salary confirmed (webhook)     | provider_cash       | user_salary         |
| Allocation to wallet           | user_salary         | user_wallet         |
| Beneficiary transfer initiated | user_salary         | transfers_in_flight |
| Transfer succeeded             | transfers_in_flight | provider_cash       |
| Transfer failed / reversed     | transfers_in_flight | user_salary         |

Balances are derived from immutable entries (`account_balances` view). **Postgres itself**
rejects unbalanced transactions (deferred constraint trigger), UPDATE/DELETE/TRUNCATE of
ledger rows, negative user balances, and edits to the audit log.

### No double runs, idempotency, retries

- Each salary payment is split **at most once**, whatever the trigger: a unique index plus a
  per-user `pg_advisory_xact_lock`. In tests, 5 concurrent Run Now calls produce exactly one split.
- Run Now requires an `Idempotency-Key` header; a replay returns the original run.
- Webhooks: signature first (HMAC-SHA512 over the raw body), then a unique `event_key`, so
  duplicates are no-ops. An event whose earlier processing crashed is safely re-processed.
- Transfers use a deterministic reference `psx_<allocation>` as the provider idempotency key.
  After a timeout we **verify before retrying** (same reference, max 3, exponential backoff).
  Status only moves forward, and a failure posts a reversal that returns the money.
- The expected salary day never triggers a split; only a confirmed pay-in does.

### Security

Server-side authorization on every route, with resources scoped by user (other users' ids
return 404). Admin routes return 404 to non-admins. Every auth action goes through our own
API, where it is rate-limited (Upstash), audited and checked for new devices.

- BVN, NIN and account numbers are AES-256-GCM encrypted at rest, stored with a keyed hash and
  last 4 digits, and masked everywhere.
- Logs redact PII and secrets; Sentry is scrubbed.
- Cookie-authenticated mutations are checked for same-origin; the app sends HSTS and frame-deny headers.
- Row Level Security denies all access through Supabase's public API.

## Local setup

```bash
pnpm install
cp .env.example .env.local   # fill in values (comments explain each)
pnpm db:migrate              # applies src/server/db/migrations
pnpm dev                     # http://localhost:3000
```

Webhooks locally: expose port 3000 (`cloudflared tunnel --url http://localhost:3000`) and set
the Paystack test webhook URL to `<tunnel>/api/webhooks/paystack`.

API without the UI: `TOKEN=$(pnpm -s tsx scripts/get-token.ts you@example.com 'Password1!')`,
then `curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/v1/me`.

## Tests

```bash
pnpm test:unit               # money, split engine (incl. fast-check properties), eligibility,
                             # scheduler, transfer state machine, schemas, rate limits, CSRF
pnpm db:test:start           # local throwaway Postgres on :54329 (set PG_BIN if needed)
pnpm test:integration        # ledger guarantees, executions, concurrency, transfers, webhooks,
                             # admin pay-in, profile/notifications, against real Postgres
pnpm test                    # both (160 tests)
```

## Known limitations and trade-offs

- **Paystack test-mode gaps.** Dedicated NUBAN is not enabled on the test business, and
  live-bank resolves are capped, so `PAYSTACK_SANDBOX_FALLBACKS=1` simulates only those two
  refused steps, clearly labelled. See [docs/TOOL_CHOICES.md](docs/TOOL_CHOICES.md).
- **Admin pay-in.** Paystack test mode cannot fund a virtual account by API, so the admin
  builds and signs the real `charge.success` payload and runs it through the same webhook handler.
- **Receipts** are printable pages (the browser's "Save as PDF" produces the PDF);
  **statements** download as CSV, and their totals reconcile to the ledger.
- **Reconciliation** compares our salary payments and transfers with Paystack's records
  (daily in cron and on demand in the admin portal). It records missing, amount and status
  mismatches as issues, and excludes admin test pay-ins and labelled simulated transfers.
- **Scheduler.** Vercel Hobby cron runs `/api/cron/daily` once a day (06:00 UTC), protected by
  `CRON_SECRET`. It handles missed-run recovery, transfer reconciliation with verify-before-retry,
  upcoming-split and salary-awaited reminders. Pay-in webhooks remain the real trigger.
- **Not built yet (time-boxed):**
  - analytics charts, wallet-to-salary moves
  - data export and account closure, MFA
  - Playwright e2e tests
  - These are tracked in PLAN.md §14.
- **GitHub Actions.** CI is configured, including a Postgres service for integration tests,
  but GitHub currently refuses to start jobs because of an account billing lock.
- **KYC in sandbox.** Dojah's sandbox has a single test BVN (`22222222222`) and NIN
  (`70123456789`) with fixed names, so name matching and the one-ID-per-account rule are
  enforced only in live mode; every test account can reuse the sandbox numbers. Only Nigeria is live; other countries are configured
  as an extension point in the region router.
