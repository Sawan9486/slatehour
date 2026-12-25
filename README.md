# Slatehour

An appointment book for small businesses: branded booking pages, card deposits, email confirmations and reminders, and a calendar for the owner. Multi-tenant, with each business's data kept apart by Postgres row-level security.

> **Demo project with fictional data.** Juniper Row Salon and Stonecrop Physical Therapy are made up. Razorpay runs in test mode: no real payments. The demo has no domain, so emails aren't delivered; every one is shown, with its calendar file, in the app's demo outbox.

The live address goes here once the demo is online. Until then it runs on your own machine (below).

- Salon booking page: `/b/juniper-row`
- Clinic booking page: `/b/stonecrop`
- Dashboard: `/signin`, then "Sign in as Dana (owner)"
- Demo outbox: `/dashboard/outbox`, or "See the confirmation email" after you book
- Test card for deposits: `4100 2800 0000 1007`, any future date, any CVV; on the test bank page press Success (or Failure for a declined payment)

## The problem

Booking looks simple until you build it. Slots have to respect working hours, breaks, time off, buffers between appointments, minimum notice, time zones and daylight saving. Two clients must never get the same slot, even if they click at the same moment. In a multi-tenant product, one business must never see another's clients. And payments need webhooks that are safe to receive late, twice or out of order.

Slatehour is a working answer to each of those, with tests.

## Features

**Clients**

- Book without an account: service, staff (or anyone available), time, details
- Times shown in the business's time zone, with a switch to your own
- Deposits through Razorpay Checkout; the slot is held for 30 minutes while you pay, and a payment that arrives too late is refunded
- Confirmation email with a calendar file (ICS); reminder 24 hours before (in the demo, both appear in the outbox)
- Reschedule or cancel from a private link, within the business's policy; deposit refunded automatically when allowed

**Owners and staff**

- Day and week calendar by staff member, with buffers, breaks and time off shown
- Bookings and clients lists with search and filters
- Services (duration, price, buffers, deposit), staff, weekly hours, breaks, time off
- Stats: bookings, service revenue, deposits, no-show rate, against the previous period
- Plans through Razorpay Subscriptions, with a billing page to change or cancel the plan and see invoices
- Each business sets its own accent colour and booking policy (logo and cover uploads are built and tested, but switched off in this demo)
- Demo outbox: every confirmation, change, cancellation and reminder email as it would arrive, with the ICS attachment and what's inside it

**Under the hood**

- Postgres exclusion constraint: overlapping bookings for the same staff member can't be stored
- Row-level security on every tenant table, plus tests that try to read across tenants
- Availability engine as a pure, fully tested function, including daylight-saving dates
- Signed, idempotent payment webhooks, behind a small payment provider interface
- Hourly scheduled jobs from GitHub Actions, protected by a secret, safe to run late or twice

## Stack

Next.js (App Router) · TypeScript · Tailwind CSS · Radix UI · PostgreSQL on Neon · Drizzle ORM · Better Auth · Razorpay (Orders, Checkout, Subscriptions) · React Email (+ Resend, optional) · Luxon · Vitest · Playwright · Vercel · GitHub Actions

## Architecture

```text
Browser ──> Vercel (Next.js: /b/{slug} booking pages, dashboard, API routes)
              ├── lib/availability  pure slot engine
              ├── lib/booking       the only code that writes bookings (one transaction)
              ├── lib/email         renders each email, stores it with its ICS for the demo outbox
              ├──> Neon Postgres    RLS per tenant, exclusion constraint on staff + time
              └──> Razorpay         Checkout, Subscriptions, signed webhooks back to /api/razorpay/webhook
GitHub Actions (hourly, nightly) ──POST + secret──> /api/cron/reminders, /expire-holds, /reset-demo
```

Each tenant lives on a path (`/b/juniper-row`), and everything else, including the manage link, sits under it. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

How double booking is prevented:

```sql
alter table bookings add constraint bookings_no_overlap
  exclude using gist (staff_id with =, tstzrange(block_start_at, block_end_at, '[)') with &&)
  where (status in ('pending_payment', 'confirmed'));
```

A test fires ten booking requests for the same slot at once; exactly one succeeds.

## Run locally

Requirements: Node 22.18 or newer, pnpm, Docker.

```bash
git clone https://github.com/Sawan9486/slatehour.git
cd slatehour
pnpm install --frozen-lockfile
pnpm db:up                                       # Postgres 17 in Docker; makes its own local passwords and secrets
pnpm with-owner-db pnpm db:migrate
pnpm with-owner-db pnpm seed
DEMO_MODE=true pnpm with-db pnpm dev -p 3200     # http://localhost:3200
```

No `.env` file is needed for this. `with-db` gives the app its settings from the `.local/` folder that `db:up` makes, and `with-owner-db` adds the database owner, for migrations and seeding only.

Deposits and plans need Razorpay test keys: `pnpm razorpay:keys` asks for them with hidden input and writes `.env.local`; `pnpm razorpay:check` confirms the account can create USD orders, plans and subscriptions. Everything else works without them. Razorpay can't send webhooks to localhost: after a test payment, `pnpm webhook:send` posts the signed event for you.

Tenants are at `http://localhost:3200/b/juniper-row` and `/b/stonecrop`. A scheduled job can be run by hand: `pnpm with-db env APP_URL=http://localhost:3200 JOB=reminders ./scripts/call-job.sh`.

Tests:

```bash
pnpm test                              # unit
pnpm with-test-db pnpm test:int        # integration, against the local Postgres
DEMO_MODE=true pnpm with-db pnpm build # the browser tests run the built app
pnpm with-test-db pnpm test:e2e        # browser tests (first: pnpm exec playwright install chromium)
```

Database drift check:

```bash
pnpm with-owner-db pnpm db:check            # live database vs a fresh build of db/migrations
pnpm with-owner-db pnpm db:rebuild --yes    # local only: rebuild from the migrations, then pnpm seed
```

`db:check` rebuilds the reference database `slatehour_check` (made by `pnpm db:up`) from `db/migrations`, then compares it with the live one: columns, check and exclusion constraints, indexes, row-security flags and policies, grants, functions, triggers, extensions and the hash of every applied migration. Any difference fails it, and CI runs it after `db:migrate`. Migrations are append-only: editing one that has already been applied leaves older databases on the old definition, and `db:check` reports it as a changed migration hash. Fix a local database with `db:rebuild --yes` and a reseed; it refuses any server that isn't this machine. A deployed database gets a new migration instead.

## Environment variables

| Name                                             | What it is                                                                              |
| ------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                   | Postgres URL for the app role (`slatehour_app`, no RLS bypass)                          |
| `DATABASE_ADMIN_URL`                             | Postgres URL for migrations and seeding                                                 |
| `BETTER_AUTH_SECRET`                             | Better Auth secret, 32+ random characters                                               |
| `BETTER_AUTH_TELEMETRY`                          | `0`: telemetry off                                                                      |
| `NEXT_PUBLIC_APP_URL`                            | Base URL of the app                                                                     |
| `EMAIL_DELIVERY`                                 | `outbox` (default) or `owner-copy`                                                      |
| `OWNER_INBOX`                                    | Your own Resend account address; the only address the app will send to                  |
| `RESEND_API_KEY`, `EMAIL_FROM`                   | Optional; `EMAIL_FROM` is `Slatehour <onboarding@resend.dev>` without a domain          |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`         | Test keys (`rzp_test_…`); live keys are rejected                                        |
| `RAZORPAY_WEBHOOK_SECRET`                        | A random value you choose and enter in the Razorpay dashboard                           |
| `RAZORPAY_PLAN_STUDIO`, `RAZORPAY_PLAN_PRACTICE` | Plan IDs from `pnpm razorpay:setup`                                                     |
| `CRON_SECRET`                                    | Bearer token for the scheduled job routes; also a GitHub Actions secret, with `APP_URL` |
| `TOKEN_PEPPER`                                   | Secret used when hashing manage-link tokens                                             |
| `BLOB_READ_WRITE_TOKEN`                          | Not used yet: uploads are off until a storage adapter is added                          |
| `REPO_URL`                                       | Optional: shows a link to the code on the home page                                     |
| `DEMO_MODE`                                      | `true` enables demo sign-in, the demo banner and nightly reset                          |

## Runs on free plans

Everything here is free: Vercel Hobby on a `*.vercel.app` address, Neon's free Postgres, Razorpay in test mode, GitHub Actions on a public repo, and (optionally) Resend's free tier. How it stays free:

- **No domain.** Each business is a path, `/b/juniper-row`, instead of a subdomain.
- **No email to clients.** Resend can't deliver beyond your own address without a domain, so the app stores every email and shows it in the demo outbox, ICS included.
- **Schedules on GitHub Actions.** Vercel's free cron runs once a day; a GitHub workflow calls the job routes hourly instead. GitHub pauses schedules on repos with no activity for 60 days: if the outbox footer says a job is late, re-enable the workflow in the Actions tab.
- **Test payments.** Razorpay turns a webhook off after 24 hours of failed deliveries: if payments stop confirming, turn it back on in the Razorpay dashboard.
- **Small data.** The seed is about 15 MB and resets nightly, well inside Neon's free storage.

What paying a little would add later: a domain (about $10–15 a year) for real email to clients and tenant subdomains, payouts to each business, and SMS reminders. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) section 11.

## Credits

- Fonts: Newsreader (Production Type) and Public Sans (USWDS), via Google Fonts, SIL Open Font License
- Icons: Lucide (ISC licence)
- Photo: Juniper Row's cover is by [Tile Merchant Ireland on Unsplash](https://unsplash.com/photos/g2u8gq5XcwE) (Unsplash License), cropped, with the real salon's stickers and a laptop logo made plain. Stonecrop has no photo on purpose.
- Email rendering: React Email's `@react-email/render` (MIT). Calendar files: `ics` (ISC).
- No AI-generated people are used anywhere.

## Licence

Copyright (c) 2026 Sawan9486. All rights reserved.

The code is published so it can be read as a portfolio project. Using, copying, changing or selling it needs written permission. Third-party packages, fonts and photos keep their own licences. The full text is in [LICENSE](LICENSE).

## Note

This is a portfolio project by Sawan9486. The businesses, people, emails and phone numbers are fictional (phone numbers use the reserved 555-01XX range). It is not a commercial product.
