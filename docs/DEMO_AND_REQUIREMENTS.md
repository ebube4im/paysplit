# PaySplit — what's built, requirement coverage, and demo script

Live: https://paysplit-opal.vercel.app · Admin: `/admin` · API docs: `/api/docs` ·
Repo: https://github.com/ebube4im/paysplit

Demo Video: https://drive.google.com/drive/folders/1ApJtUA6rX6g8VQ7iSgsD5KVpIUS6cY_V?usp=sharing  

Status key: ✅ done · 🟡 partial (what's missing is stated) · ❌ not built

## 1. PRD functional requirements (FR-01 … FR-33)

| FR    | Requirement                                                | Status | Where / notes                                                                                                                                                 |
| ----- | ---------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-01 | Register + email verification                              | ✅     | `/sign-up`, Supabase Auth via Brevo SMTP, `/auth/confirm`, resend with 60 s cooldown                                                                          |
| FR-02 | Dashboard + resume onboarding                              | ✅     | 8-step setup checklist with progress on `/dashboard`                                                                                                          |
| FR-03 | Country + phone                                            | ✅     | `/onboarding`; phone validated per country and stored as E.164                                                                                                |
| FR-04 | BVN/NIN + liveness (+ intl fields)                         | ✅     | `/onboarding/kyc`, Dojah sandbox; camera selfie or upload; per-country field config (NG live)                                                                 |
| FR-05 | KYC status model                                           | ✅     | not_started → in_progress → action_required / approved (+ rejected, reverification)                                                                           |
| FR-06 | Backend eligibility enforcement                            | ✅     | `assertEligible` on every money action; unverified = 403 `KYC_REQUIRED` via the API too                                                                       |
| FR-07 | Dedicated account: provision, display, copy, dedupe        | ✅     | Auto-provisioned on KYC approval; copy button; one account per user. DVA number is a labelled sandbox simulation (Paystack has DVA disabled on this business) |
| FR-08 | Expected salary day (1–31, last-day clamp, never triggers) | ✅     | Settings; clamped for short months; only reminders, never splits                                                                                              |
| FR-09 | Wallets (+ target, Save / Save & Create Rule)              | ✅     | `/destinations` create dialog with both buttons                                                                                                               |
| FR-10 | Wallet detail                                              | 🟡     | Card shows balance, target progress and linked rule; activity API exists (`/wallets/{id}/activity`); no dedicated detail page                                 |
| FR-11 | Wallet → salary account (should-have)                      | ❌     | Ledger posting defined (`walletToSalary`); endpoint and UI not built                                                                                          |
| FR-12 | Beneficiaries (+ account resolve)                          | ✅     | Bank list, live name resolve before save, encrypted account number, duplicate check                                                                           |
| FR-13 | Beneficiary detail                                         | 🟡     | Card with masked account and linked rule; reveal (audited) and transfer history APIs; no dedicated page                                                       |
| FR-14 | Create rule                                                | ✅     | Rule builder: destination, fixed or %, priority, one rule per destination                                                                                     |
| FR-15 | Allocation & priority                                      | ✅     | % of the original salary, round down, priority, then created, then id                                                                                         |
| FR-16 | Review & activate                                          | ✅     | Review step → Save draft or Activate; blocks > 100% active percentages                                                                                        |
| FR-17 | Manage rules                                               | ✅     | Activate, pause, delete in UI; edit and reorder via API                                                                                                       |
| FR-18 | Automatic + Run Now                                        | ✅     | Webhook-triggered automatic split; Run Now with preview + Idempotency-Key                                                                                     |
| FR-19 | Insufficient funds & remainder                             | ✅     | Skip and continue, never partial; remainder stays in the salary account                                                                                       |
| FR-20 | Split history                                              | ✅     | History table + per-run detail (requested / allocated / available before / skip reason / transfer)                                                            |
| FR-21 | Dashboard                                                  | 🟡     | Balance (show/hide), account details, KPIs, wallets, recent splits, Run Now; **charts (cash-flow bar, partition donut) not built**                            |
| FR-22 | Transaction history                                        | ✅     | `/transactions` from the ledger, with type, date range and search filters                                                                                     |
| FR-23 | Detail, receipts, statements                               | ✅     | Receipt page (print to PDF); CSV statement that reconciles to the ledger                                                                                      |
| FR-24 | Notification preferences + emails                          | 🟡     | In-app + email for every event, dedupe, mandatory vs optional enforced in backend; **no preferences UI**                                                      |
| FR-25 | Profile / salary account / settings                        | 🟡     | Profile, verification, salary account, salary day; **no change-password or recent-logins UI** (reset-password flow works)                                     |
| FR-26 | Data protection & access                                   | 🟡     | Encryption, masking, RLS, per-user scoping, audit log; **no data export / account closure**                                                                   |
| FR-27 | Ledger                                                     | ✅     | Double entry, DB-enforced balance, immutable entries, derived balances                                                                                        |
| FR-28 | Duplicate prevention & failures                            | ✅     | Webhook dedupe, one split per salary, idempotent transfers, verify before retry, reversals                                                                    |
| FR-29 | Admin auth                                                 | ✅     | `/admin/sign-in`; non-admins get 404                                                                                                                          |
| FR-30 | Admin users                                                | ✅     | Search, KYC status, pay-in eligibility with reason (no separate detail page)                                                                                  |
| FR-31 | Admin salary transactions & config                         | ✅     | Platform-wide salary payments; reconciliation runs and issues                                                                                                 |
| FR-32 | Admin pay-in & runs                                        | ✅     | Signed `charge.success` through the real webhook path; live per-rule result; run history                                                                      |
| FR-33 | Admin settings                                             | ❌     | Admin profile/settings page not built                                                                                                                         |

**Score:** 25 ✅ · 6 🟡 · 2 ❌.

## 2. Brief & Scope "hard parts"

| Requirement                                      | Status                                                                                    |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Allocation engine                                | ✅ pure function, 50+ unit and property tests                                             |
| Integer minor units                              | ✅ bigint kobo everywhere; strings over the API                                           |
| Double-entry ledger                              | ✅ derived balances; Postgres rejects unbalanced, edited or negative                      |
| Scheduler + manual + missed runs + no dupes      | ✅ daily Vercel cron; Run Now; missed-run recovery; unique index + advisory lock          |
| Idempotency & webhooks                           | ✅ HMAC-SHA512, event dedupe, Idempotency-Key, deterministic transfer refs                |
| Reconciliation surfaced                          | ✅ daily + admin button; issues table in admin                                            |
| Security + audit                                 | ✅ authz, rate limits, CSRF origin check, encryption, redaction, append-only audit        |
| Provider-agnostic (ports & adapters)             | ✅ Payment / Verification / Email ports; region router; architecture test                 |
| Tiered limits                                    | ✅ ₦1m per transfer, ₦5m per day for tier 1; unverified = no disbursement                 |
| Notifications & email                            | ✅ in-app + Brevo; new-device alert; receipts; failed-transfer alerts                     |
| Tests                                            | ✅ 164 (unit, property, integration on real Postgres)                                     |
| OpenAPI                                          | ✅ `/api/openapi.json` + interactive `/api/docs`                                          |
| WCAG 2.2 AA                                      | 🟡 labels, focus rings, keyboard, status text + colour, `aria-live`; no automated axe run |
| Monthly summary email, MFA, analytics, e2e tests | ❌ not built                                                                              |

## 3. Before recording: one-time setup (about 5 min)

1. **Vercel → Settings → Environment Variables:** set `EMAIL_FROM` to your verified Brevo sender, then **Redeploy**.
2. **Supabase:** Authentication → URL Configuration has the Site URL and redirect URLs; SMTP is Brevo; both email templates use the `token_hash` links.
3. **Two inboxes:** one for the demo user, one for the admin. A Gmail `+alias` works, e.g. `you+admin@gmail.com`.
4. **Create the admin:** sign up and verify the admin account, then run `pnpm tsx scripts/make-admin.ts you+admin@gmail.com`.
5. **Optional sanity check:** https://paysplit-opal.vercel.app/api/health should show everything `ok` except Sentry.

## 4. Demo video script (3–5 min)

| Time      | Show                                                                                                                                         | Say                                                                                                                                     |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:20 | Home page, scroll to "₦500,000 arrives"                                                                                                      | What PaySplit does; the example split with a skipped rule                                                                               |
| 0:20–0:50 | `/sign-up` → live password rules → email → click link → `/onboarding`                                                                        | Real Supabase Auth; verification email via Brevo                                                                                        |
| 0:50–1:20 | Country Nigeria + phone → KYC: BVN `22222222222` → selfie                                                                                    | Dojah sandbox; approved only when identity **and** liveness pass; salary account opens automatically                                    |
| 1:20–1:35 | Dashboard: salary account card (copy number), checklist                                                                                      | Dedicated account; resumable onboarding                                                                                                 |
| 1:35–2:15 | Destination: create wallets "Emergency" (target ₦500,000) and "Car"; add beneficiary "Mum" (Paystack Test Bank, `0000000000`, name resolves) | Account name comes from the bank, not the user                                                                                          |
| 2:15–2:50 | Split Rules: Emergency 20% P1 · Mum ₦100,000 P2 · Car ₦450,000 P3 · (optional 4th) → review → Activate                                       | Priorities, review step, % of original salary                                                                                           |
| 2:50–3:30 | Admin (other browser/incognito) `/admin/sign-in` → user → pay-in ₦500,000 → Review → Confirm                                                 | Signed `charge.success` through the same webhook handler; result shows Car **skipped: insufficient funds**, others allocated, remainder |
| 3:30–4:00 | User: dashboard → split detail page → Transactions → receipt → CSV statement                                                                 | Requested vs allocated vs available; statement closing = ledger balance                                                                 |
| 4:00–4:20 | Notifications page (salary received, split result, receipts)                                                                                 | In-app + email, deduplicated                                                                                                            |
| 4:20–4:45 | Admin: click pay-in again with the same user → new salary; Run Now on user shows "already split"; Reconciliation button                      | One split per salary; idempotency; reconciliation                                                                                       |
| 4:45–5:00 | `/api/docs` and GitHub README                                                                                                                | Ports & adapters, double-entry ledger, 164 tests, honest sandbox notes                                                                  |

**Tip:** to show "no double runs" live, open Run Now right after the automatic split. The preview
returns "Your latest salary has already been split".

## 5. Manual test checklist

- [ ] Sign up with a weak password → live rules show what's missing; server rejects it too.
- [ ] Sign in with a wrong password → generic "Incorrect email or password".
- [ ] Before KYC: Run Now is disabled, and the API `POST /api/v1/split-executions` returns 403 `KYC_REQUIRED`.
- [ ] KYC with an 11-digit number that isn't a sandbox value → "could not verify".
- [ ] Create two rules for the same wallet → second is blocked ("already has a split rule").
- [ ] Activate percentage rules totalling > 100% → blocked.
- [ ] Admin pay-in to an unverified user → "Not eligible" with the reason.
- [ ] Sign in from a second browser → "New sign-in" notification + email.
- [ ] Guest visiting `/dashboard` → redirected to sign-in; non-admin visiting `/admin` → 404.
- [ ] Statement CSV closing balance equals the dashboard salary balance.
- [ ] `pnpm test` → 164 passing (needs `pnpm db:test:start`).
