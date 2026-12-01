# PaySplit

Automatically split a salary — the moment it lands in a dedicated virtual account — into savings
wallets and beneficiary bank accounts, with a double-entry ledger, idempotent transfers and full
audit trail.

**Live:** https://paysplit-opal.vercel.app (health: `/api/health`)

> Work in progress, built phase by phase from [PLAN.md](PLAN.md). Demo video, test accounts and
> the full architecture write-up are added as phases land.

## Money rules (summary)

- All amounts are integer **kobo** in `bigint` (API: strings). No floating point anywhere.
- Percentages are **basis points** (12.5% = 1250) of the **original salary amount**.
- Percent amounts are **rounded down** to the kobo; the sub-kobo remainder stays in the salary account.
- Rules run by priority (1 first), then creation time, then id. A rule that does not fit the
  remaining funds is **skipped (never partially funded)** and the next rule still runs.
- Each salary payment is split **at most once** (unique index + per-user advisory lock);
  Run Now splits the most recent unsplit salary payment.
- **Double-entry ledger**: every movement is a balanced transaction; balances are derived from
  immutable entries. Postgres itself rejects unbalanced transactions, edits/deletes of entries
  and negative user balances.
- Transfers use a deterministic reference (`psx_<allocation>`) as the provider idempotency key;
  timeouts are verified before any retry (same reference, max 3 attempts); failures post a
  reversal that returns funds to the salary account.

## Stack

Next.js 15 (App Router, TypeScript) · Supabase (Postgres + Auth) · Drizzle ORM · Paystack (test)
· Dojah (sandbox) · Brevo · Upstash · Tailwind + shadcn/ui · Vitest · Playwright · Vercel.
Rationale for each choice: `docs/TOOL_CHOICES.md` (Phase 10).

## Local setup

```bash
pnpm install
cp .env.example .env.local   # fill in values (see comments in the file)
pnpm db:migrate              # applies src/server/db/migrations to DIRECT_DATABASE_URL
pnpm dev                     # http://localhost:3000
```

### Tests

```bash
pnpm test:unit               # pure domain tests incl. fast-check property tests
pnpm db:test:start           # local throwaway Postgres on :54329 (needs a PostgreSQL install;
                             # set PG_BIN to its bin folder if not on PATH)
pnpm test:integration        # ledger/execution/transfer tests against real Postgres
pnpm test                    # both
```

Integration tests rebuild the schema from the real migrations on every run and refuse to run
against anything except a local database whose name contains `test`. CI runs them against a
Postgres service container.

Health check: `GET /api/health` — database connectivity + which providers are configured.

## Scripts

| Command                                                   | What it does                                        |
| --------------------------------------------------------- | --------------------------------------------------- |
| `pnpm dev` / `pnpm build` / `pnpm start`                  | Next.js dev server / production build / serve build |
| `pnpm typecheck` · `pnpm lint` · `pnpm format`            | TypeScript, ESLint, Prettier                        |
| `pnpm test` · `pnpm test:coverage`                        | Vitest unit + integration tests                     |
| `pnpm test:e2e`                                           | Playwright end-to-end + accessibility               |
| `pnpm db:generate` · `pnpm db:migrate` · `pnpm db:studio` | Drizzle migrations                                  |
| `pnpm ci`                                                 | typecheck + lint + test (what CI runs, plus build)  |

## Project layout

```
src/
  app/            UI routes ((app) shell, admin/, api/)
  components/     UI (shadcn/ui in components/ui)
  server/         core (vendor-independent domain), ports, adapters, db, services
  shared/         Zod schemas & DTO types shared by client and server
  env.ts          fail-fast environment validation
```
