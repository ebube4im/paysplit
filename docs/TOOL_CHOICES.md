# Tool choices

Every tool, platform, sandbox, language and framework used to build PaySplit, what it does here,
why it was chosen, what else was considered, and its free-tier limits or risks.

| Tool | Used for | Why chosen | Alternatives considered | Free-tier limits / risks |
|---|---|---|---|---|
| **TypeScript** (strict) | All code, front and back | One language end to end; shared Zod schemas and types between UI and API remove a whole class of integration bugs. `bigint` gives exact integer money. | Go/Java API + TS UI | None |
| **Next.js 15 (App Router)** | UI, REST API (`/api/v1`), webhooks, server components | Full stack in one repo and one deploy; server components keep secrets and DB access server-side. | NestJS API on Render + Vite SPA (two deploys; Render free tier sleeps ~50 s, which delays webhooks) | Function duration limits on Vercel Hobby |
| **Vercel (Hobby)** | Hosting, preview deploys, env vars, cron | Zero-config Next.js hosting, auto-deploy from GitHub, encrypted env vars. | Render, Netlify, Fly.io | Hobby cron is daily only; non-commercial use |
| **Supabase Postgres** | Primary database | Real Postgres: transactions, row locks, advisory locks, partial unique indexes, triggers and deferred constraints, which the ledger relies on. | Neon, PlanetScale (MySQL, no deferred constraints) | 500 MB DB; project pauses after 1 week idle |
| **Supabase Auth** | Sign-up, email verification, sign-in, password reset | A real auth provider with verification/reset flows, in the same project as the DB. Used server-side only (our routes wrap it for rate limiting + audit). | Clerk, Auth0, NextAuth | Built-in mailer only emails team members, so custom SMTP (Brevo) is configured |
| **Drizzle ORM + drizzle-kit** | Schema, typed queries, migrations | SQL-close and typed; supports `FOR UPDATE`, raw SQL and custom SQL migrations for triggers. | Prisma (weaker raw-SQL and lock ergonomics), Kysely | None |
| **postgres.js** | Postgres driver | Fast, works with the Supabase pooler (`prepare: false`). | node-postgres | None |
| **Paystack (test mode)** | Customers, dedicated virtual accounts, bank list, account resolve, transfer recipients, transfers, verify, webhooks | Nigerian rail suggested by the brief with a genuine test mode and HMAC-signed webhooks. | Flutterwave (documented fallback for DVA), Monnify | On this test account Dedicated NUBAN is **not enabled** and live-bank resolves are capped at 3/day; see "Sandbox fallbacks" below |
| **Dojah (sandbox)** | BVN lookup, NIN lookup, selfie liveness | Suggested by the brief; free sandbox with published test numbers (BVN `22222222222`, NIN `70123456789`). | Smile ID, Prembly/IdentityPass, Youverify | Sandbox returns fixed test identities, so name matching is enforced only in live mode |
| **Brevo** | Transactional email (app emails + Supabase Auth SMTP) | Free 300 emails/day to any recipient once a sender is verified. | Resend (unverified domain = own address only), SendGrid | 300/day; a Gmail sender may land in spam (no domain authentication) |
| **Upstash Redis + @upstash/ratelimit** | Rate limiting auth and sensitive endpoints | Serverless-friendly, shared across function instances. | In-memory (not shared), Vercel KV | 10k commands/day; limiter fails open if Redis is down (Supabase Auth has its own limits behind it) |
| **Tailwind CSS v4 + shadcn/ui (Radix)** | UI | Fast to match the Figma; Radix primitives are accessible (focus management, ARIA). | MUI, Chakra | None |
| **react-hook-form + Zod** | Forms and validation | Same Zod schemas validate in the browser and (authoritatively) on the server. | Formik + Yup | None |
| **lucide-react** | Icons | Consistent, tree-shaken icon set. | Heroicons | None |
| **pino** | Structured logs with redaction of PII/secrets | Fast JSON logs; `redact` paths keep BVN/NIN/account numbers/tokens out of logs. | winston | None |
| **Sentry** | Error monitoring (enabled when DSN set) | Free tier; `beforeSend` scrubber + `dataCollection` off for PII. | Highlight, Bugsnag | 5k errors/month |
| **Vitest** | Unit + integration tests | Fast, TS-native; integration tests run against real Postgres. | Jest | None |
| **fast-check** | Property tests for money and allocation invariants | Proves invariants (Σallocated ≤ available, no partial funding, determinism) over thousands of random inputs. | Hand-written cases only | None |
| **Local PostgreSQL / GitHub Actions Postgres service** | Integration test database | Tests rebuild the schema from real migrations; never touch production. | Testcontainers, PGlite (no real concurrency) | GitHub Actions blocked on this account by a billing lock at time of writing |
| **GitHub + GitHub Actions** | Source control, CI (typecheck, lint, unit + integration tests, build) | Free for public repos. | GitLab CI | See note above |
| **date-fns / date-fns-tz** | Timezone-aware pay cycles and expected salary dates | Small, pure functions; `Africa/Lagos` default per user. | Luxon, Day.js | None |
| **libphonenumber-js** | Country-aware phone validation → E.164 | Industry-standard metadata. | Regexes | None |
| **Claude Code** | AI pair-programmer used to scaffold, implement and test the codebase phase by phase from the plan | Speeds up delivery; every change was typechecked, linted and tested before commit. | — | — |

## Sandbox fallbacks (honest disclosure)

Paystack test mode on the account used here refuses two features:

1. **Dedicated virtual accounts**: `"Dedicated NUBAN is not available for your business"`.
2. **Transfer recipients for real banks**: test mode allows only 3 live-bank resolves per day,
   and test bank `001` resolves but cannot be used as a transfer recipient.

With `PAYSTACK_SANDBOX_FALLBACKS=1` (test keys only), the adapter simulates **only** those
refused steps and labels them: the account's bank shows "Paystack Test Bank (simulated DVA)",
recipients start with `RCP_SIM_` and transfers with `TRF_SIM_`. Everything else is real:
Paystack customers are created in test mode, banks and test-bank account resolution come from
Paystack, and salary pay-ins arrive as HMAC-signed `charge.success` events processed by the same
webhook handler as live traffic, through the real ledger, idempotency and split engine. Switching
to Flutterwave virtual accounts, or enabling DVA on the Paystack business, needs no change
outside the adapter, because core only depends on the `PaymentProvider` port.

**Admin test pay-in:** Paystack has no API to fund a virtual account in test mode, so the admin
flow builds the exact `charge.success` payload (channel `dedicated_nuban`), signs it with the
test secret (HMAC-SHA512) and sends it through the same webhook handler. Records are flagged
`is_test` and attributed to the admin.
