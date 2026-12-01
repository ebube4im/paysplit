# PaySplit

Automatically split a salary — the moment it lands in a dedicated virtual account — into savings
wallets and beneficiary bank accounts, with a double-entry ledger, idempotent transfers and full
audit trail.

> 🚧 Work in progress — being built phase by phase from [PLAN.md](PLAN.md). Live URL, demo video,
> test accounts and the full architecture write-up are added as phases land.

## Stack

Next.js 15 (App Router, TypeScript) · Supabase (Postgres + Auth) · Drizzle ORM · Paystack (test)
· Dojah (sandbox) · Brevo · Upstash · Tailwind + shadcn/ui · Vitest · Playwright · Vercel.
Rationale for each choice: `docs/TOOL_CHOICES.md` (Phase 10).

## Local setup

```bash
pnpm install
cp .env.example .env.local   # fill in values (see comments in the file)
pnpm db:migrate              # once the schema exists (Phase 2+)
pnpm dev                     # http://localhost:3000
```

Health check: `GET /api/health` — database connectivity + which providers are configured.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` / `pnpm build` / `pnpm start` | Next.js dev server / production build / serve build |
| `pnpm typecheck` · `pnpm lint` · `pnpm format` | TypeScript, ESLint, Prettier |
| `pnpm test` · `pnpm test:coverage` | Vitest unit + integration tests |
| `pnpm test:e2e` | Playwright end-to-end + accessibility |
| `pnpm db:generate` · `pnpm db:migrate` · `pnpm db:studio` | Drizzle migrations |
| `pnpm ci` | typecheck + lint + test (what CI runs, plus build) |

## Project layout

```
src/
  app/            UI routes ((app) shell, admin/, api/)
  components/     UI (shadcn/ui in components/ui)
  server/         core (vendor-independent domain), ports, adapters, db, services
  shared/         Zod schemas & DTO types shared by client and server
  env.ts          fail-fast environment validation
```
