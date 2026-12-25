# ARCHITECTURE: Slatehour

How Slatehour is put together, and why. Everything below runs on free plans. Check each provider's pricing page before relying on a limit.

## 1. System diagram

```mermaid
flowchart LR
  subgraph Browser
    C[Client: booking pages<br/>/b/slug/...]
    O[Owner / staff: /dashboard<br/>incl. /dashboard/outbox]
  end
  subgraph Vercel["Vercel Hobby, slatehour.vercel.app"]
    RSC[Next.js App Router<br/>server components + server actions<br/>tenant from /b/slug path]
    API[Route handlers<br/>/api/t/slug/availability<br/>/api/outbox/id/ics<br/>/api/razorpay/webhook<br/>POST /api/cron/job]
    AV[lib/availability<br/>pure engine]
    BK[lib/booking<br/>create, reschedule, cancel]
    EM[lib/email<br/>render, log to email_log,<br/>optional owner copy]
  end
  DB[(Neon Postgres free<br/>RLS on tenant_id<br/>exclusion constraint<br/>email_log, job_runs)]
  RP[Razorpay test mode<br/>Orders, Checkout,<br/>Subscriptions, Refunds]
  RS[Resend free<br/>copies to OWNER_INBOX only]
  GH[GitHub Actions<br/>schedules.yml<br/>hourly + nightly]

  C --> RSC
  O --> RSC
  RSC --> BK --> AV
  RSC --> API
  BK -->|withTenant tx| DB
  API --> DB
  BK --> RP
  RP -->|signed webhooks| API
  BK --> EM
  API --> EM
  EM -->|always| DB
  EM -.->|only if EMAIL_DELIVERY=owner-copy| RS
  GH -->|POST, Bearer CRON_SECRET| API
```

There is no middleware host rewrite: tenants are resolved from the `/b/{slug}` path only. The demo outbox reads `email_log`; nothing is emailed to clients.

## 2. Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Language | TypeScript strict | Default; types carry the domain rules |
| Framework | Next.js App Router | Server components for fast booking pages; server actions for forms |
| Styling | Tailwind CSS with tokens from DESIGN.md | Theme replaced, not extended; tenant accent via CSS variables |
| UI primitives | Radix (Dialog, Popover, RadioGroup, Switch) | Accessible behaviour; all styling ours |
| Database | Neon Postgres | Free tier, branching for tests, supports RLS and btree_gist |
| ORM | Drizzle + drizzle-kit migrations | Typed SQL close to the metal; raw SQL for RLS and constraints |
| DB driver | `pg`. `@neondatabase/serverless` Pool (WebSocket) is added with the Neon project at deployment, behind the same client | Transactions and `set_config` need a session-capable driver; the HTTP driver can't hold a transaction across statements |
| Time | Luxon | Mature IANA zone and DST handling; explicit about nonexistent and repeated local times |
| Auth | Better Auth (free, open source), exact version pinned, Drizzle adapter, telemetry off: a demo sign-in endpoint (our own small plugin) only when `DEMO_MODE=true`, the magic-link plugin through Resend only when `RESEND_API_KEY` is set | One-click demo sign-in for visitors; magic links reach only the developer's own address without a domain, which is the one real account. Sessions live in Postgres with no cookie cache, so signing out ends a session at once. The route answers only the endpoints we use; everything else is 404. |
| Validation | Zod | Forms, route params, webhooks payload pieces, env |
| Payments | Razorpay, test mode: a small REST adapter on the server, `checkout.js` in the browser | Orders and Standard Checkout for deposits; Subscriptions for plans. Behind `lib/payments/provider.ts`, so another provider (Stripe, say) could be added later; only the Razorpay one is built |
| Email | React Email templates, stored in `email_log` and shown in the demo outbox; Resend free for optional copies to `OWNER_INBOX` | No domain, so Resend can't reach clients; the outbox makes every email visible anyway |
| ICS | `ics` npm package (or a 60-line generator if the package can't do SEQUENCE/METHOD) | Standard calendar file |
| Rate limiting | Postgres table with fixed windows (`rate_limits`) | No extra service; enough for a demo |
| Tests | Vitest, Playwright, Postgres 17 in Docker / GitHub Actions service | Real Postgres needed for RLS and exclusion constraints |
| Hosting | Vercel Hobby on `*.vercel.app` | Free for non-commercial use; no domain needed |
| Schedules | GitHub Actions scheduled workflow | Free on a public repo; hourly, unlike Hobby cron (daily) |

## 3. Folder structure

```text
.
├── db/migrations/       # drizzle-kit's tables and hand-written SQL: app role, row security, constraints
├── docs/                # this file, requirements, design, demo data, speed
├── scripts/             # migrate, seed, schema check, scheduled job caller, Razorpay test tools
├── src/
│   ├── env.ts           # settings, checked with Zod
│   ├── proxy.ts         # the content security policy, nothing else
│   ├── app/
│   │   ├── page.tsx, terms/, privacy/, signin/, styleguide/
│   │   ├── b/[slug]/    # booking pages: book, details, pay, confirmed, find, m/[token] (manage)
│   │   ├── dashboard/   # [slug]: Today, calendar, bookings, clients, services, staff, hours,
│   │   │                #   stats, billing, settings, outbox
│   │   └── api/         # availability, outbox calendar files, Razorpay webhook, auth, cron jobs
│   ├── components/      # ui, booking, dashboard, outbox, site, brand, auth, payments
│   ├── lib/
│   │   ├── availability/  # the slot engine: no database, no clock
│   │   ├── booking/       # create, reschedule, cancel, policy, tokens: the only place bookings are written
│   │   ├── db/            # schema, client, withTenant
│   │   ├── payments/      # provider interface, Razorpay adapter, webhook
│   │   ├── billing/       # plans and subscriptions
│   │   ├── email/, ics/, outbox/
│   │   ├── jobs/          # reminders, expire-holds, reset-demo
│   │   ├── auth/, security/, tenancy/, uploads/
│   │   └── seed/, stats/, public/, slots/, dashboard/
│   └── styles/tokens.css  # every design token
├── tests/               # integration (real Postgres), e2e (Playwright), unit
└── .github/workflows/   # CI, and the only scheduler
```

## 4. Data model

All IDs `uuid` (`gen_random_uuid()`), all times `timestamptz` in UTC, all money integer cents. Every table except `tenants`, `users`, the Better Auth tables, `payment_events`, `rate_limits` and `job_runs` has `tenant_id uuid not null references tenants(id) on delete cascade`, RLS enabled and forced.

### tenants
| Column | Type | Notes |
| --- | --- | --- |
| id | uuid pk | |
| slug | text unique | `^[a-z0-9-]{3,40}$`, not reserved |
| name | text | |
| timezone | text | IANA, e.g. `America/Chicago` |
| currency | char(3) | `USD` |
| phone, email | text | |
| address | jsonb | `{line1, line2, city, region, postal, country}` |
| intro | text | 0–400 |
| accent_hex | text | validated 4.5:1 |
| logo_url, cover_url | text null | |
| cancellation_window_hours | int | default 24 |
| min_notice_minutes | int | default 120 |
| horizon_days | int | default 60 |
| slot_step_minutes | int | default 15 |
| plan | text | `starter` \| `studio` \| `practice` |
| billing_subscription_id | text null | current Razorpay subscription (`sub_…`); null for a seeded plan |
| billing_event_at | timestamptz null | time of the last subscription event applied; older events are ignored |
| subscription_status | text | `active`, `past_due`, `canceled`, `none` |
| past_due_since | timestamptz null | |
| is_demo | boolean | true for seeded tenants |
| created_at, updated_at | timestamptz | |

### billing_subscriptions
Every Razorpay subscription a business has started (`sub_…` as the primary key): plan, Razorpay's status, the subscription it replaces, a scheduled downgrade, cancel at period end, period end, next charge, and the time of the last event applied. `tenants.billing_subscription_id` names the current one. RLS as for every tenant table; the app role never deletes.

`tenants` has RLS too, with a policy allowing `select` by `id = app.tenant_id`; public slug lookup goes through a `security definer` function `tenant_public_by_slug(slug)` that returns only public columns.

### users, memberships
| Table | Columns |
| --- | --- |
| users | id uuid pk, email citext unique, name text, email_verified boolean, image text, created_at, updated_at. Better Auth's `user` model; global, nothing in it says which business or role |
| sessions | id uuid pk, user_id → users, token text unique, expires_at, created_at, updated_at, ip_address and user_agent (always null: a check keeps them empty). Better Auth's `session` model |
| verifications | id uuid pk, identifier (the hashed magic-link token), value, expires_at, created_at, updated_at. Better Auth's `verification` model |
| accounts | Better Auth's `account` model, required by its schema but unused: no social or password sign-in, so the app has no grant on it |
| auth_rate_limits | id uuid pk, key text unique, count, last_request bigint. Better Auth's rate limits, in Postgres so every server instance shares them |
| memberships | id, tenant_id, user_id → users, role text (`owner` \| `staff`), staff_id uuid null → staff, created_at; unique (tenant_id, user_id) |

### staff, services, staff_services
| Table | Columns |
| --- | --- |
| staff | id, tenant_id, display_name text, credentials text null (e.g. "DPT"), bio text, initials text(2), active bool, sort_order int, created_at |
| services | id, tenant_id, name text, description text, category text, duration_min int check 10–480, price_cents int ≥ 0, deposit_cents int check 0 ≤ deposit ≤ price, buffer_before_min int 0–60, buffer_after_min int 0–60, active bool, sort_order int |
| staff_services | tenant_id, staff_id, service_id; pk (staff_id, service_id) |

### working_hours, breaks, time_off
| Table | Columns |
| --- | --- |
| working_hours | id, tenant_id, staff_id, weekday smallint 1–7 (ISO, Monday = 1), start_local time, end_local time, check end > start |
| breaks | id, tenant_id, staff_id, weekday smallint, start_local time, end_local time, label text |
| time_off | id, tenant_id, staff_id, starts_at timestamptz, ends_at timestamptz, all_day bool, reason text null |

### clients
| Column | Type | Notes |
| --- | --- | --- |
| id, tenant_id | uuid | |
| email | citext | unique (tenant_id, email) |
| first_name, last_name | text | |
| phone | text null | E.164 |
| notes | text null | owner-only notes |
| created_at | timestamptz | |

### bookings
| Column | Type | Notes |
| --- | --- | --- |
| id, tenant_id | uuid | |
| service_id, staff_id, client_id | uuid fk | |
| start_at, end_at | timestamptz | appointment itself |
| buffer_before_min, buffer_after_min | int | copied from the service at booking time |
| block_start_at, block_end_at | timestamptz | `start_at - buffer_before`, `end_at + buffer_after`, set by `lib/booking` (a generated column can't be used: `timestamptz ± interval` is not immutable) |
| status | text | `pending_payment`, `confirmed`, `completed`, `no_show`, `canceled`, `expired` |
| price_cents, deposit_cents | int | snapshot at booking |
| deposit_status | text | `none`, `pending`, `paid`, `refund_due`, `refunded`, `forfeited` |
| payment_order_id, payment_id, refund_id | text null | Razorpay `order_…`, `pay_…`, `rfnd_…`; `payment_order_id` unique |
| hold_expires_at | timestamptz null | for pending_payment |
| manage_token_hash | bytea | sha256(token ‖ TOKEN_PEPPER) |
| client_timezone | text null | |
| client_note | text null | 280 chars |
| source | text | `public`, `dashboard` |
| ics_sequence | int default 0 | |
| reminder_sent_at, canceled_at | timestamptz null | |
| canceled_by | text null | `client`, `owner`, `staff`, `system` |
| created_at, updated_at | timestamptz | |

Constraint (in `0004_constraints.sql`):

```sql
alter table bookings add constraint bookings_no_overlap
  exclude using gist (staff_id with =, tstzrange(block_start_at, block_end_at, '[)') with &&)
  where (status in ('pending_payment', 'confirmed'));
```

Indexes: `(tenant_id, start_at)`, `(tenant_id, staff_id, start_at)`, `(tenant_id, client_id)`, `(manage_token_hash)` unique, `(status, hold_expires_at)` for the hold sweeper.

The buffers are copied onto the booking so editing a service later doesn't change existing blocks. A check constraint enforces `block_start_at <= start_at and block_end_at >= end_at`.

### Supporting tables
| Table | Columns | Scope |
| --- | --- | --- |
| booking_events | id, tenant_id, booking_id, type text, actor text, data jsonb, created_at | tenant |
| email_log | id, tenant_id, booking_id null, kind text, from_name text, to_email text, to_name text, subject text, html text, text_body text, ics text null (exact attachment), delivery text (`outbox`, `owner_copy`, `copy_failed`), resend_id text null, created_at; index (tenant_id, created_at desc), (tenant_id, booking_id) | tenant |
| payment_events | id text pk (the `x-razorpay-event-id` header), type text, tenant_id uuid null, event_at (the event's own `created_at`), received_at, processed_at null, error text null | global (webhook arrives before tenant is known) |
| rate_limits | key text, window_start timestamptz, count int; pk (key, window_start) | global |
| job_runs | id, job text, started_at, finished_at null, ok bool null, processed int, error text null; index (job, started_at desc); trimmed to 30 days by `reset-demo` | global (counts only, no tenant data) |

### RLS

```sql
alter table bookings enable row level security;
alter table bookings force row level security;
create policy tenant_isolation on bookings
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
```

`nullif` matters: once a pooled connection has used `set_config(..., true)`, the setting reads back as an empty string after the transaction, and `''::uuid` raises an error instead of matching no rows.

Row security does not cover everything, so three more rules apply:
- **Foreign keys skip row security.** Every reference between tenant tables is a composite key on `(tenant_id, id)`, so a booking can't point at another tenant's staff, service or client.
- **`TRUNCATE` skips row security.** `slatehour_app` gets only the `select`, `insert`, `update` and `delete` grants it needs, per table.
- **Lookups before the tenant is known** (slug to tenant, user to memberships) go through small `security definer` functions with a fixed `search_path`. They are owned by `slatehour_lookup`, a no-login role with `select` on only the columns it returns and its own read policy. No role needs `BYPASSRLS`, and forced row security still applies to the owner.

Same policy on every tenant table. `withTenant`:

```ts
export async function withTenant<T>(tenantId: string, fn: (tx: Tx) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    return fn(tx);
  });
}
```

Migrations run as the owner role (`DATABASE_ADMIN_URL`); the app runs as `slatehour_app` (`DATABASE_URL`), which has DML grants only and no `BYPASSRLS`. It can't delete tenants, staff, services, clients or bookings; for the nightly reset it may call `demo.clear_tenant()`, which empties the current `withTenant` tenant and only if it is a demo one. Public pages resolve the tenant from the `/b/{slug}` path; webhooks and scheduled jobs resolve it from the event's `notes`, checked against the row, or from the row itself; all then call `withTenant`. Jobs that span tenants (reminders, reset) loop over tenant IDs and open one `withTenant` transaction per tenant.

## 5. Routes and server actions

### Public
| Route / action | Input | Output |
| --- | --- | --- |
| `GET /api/t/{slug}/availability` | `serviceId`, `staffId?` (or `any`), `from` (YYYY-MM-DD), `to` (≤ 14 days), `tz?` | `{ timezone, slots: [{ start: ISO, end: ISO, staffId, staffName }] }`; cached 30 s per key; 404 for unknown slug |
| action `createBooking` | `{ slug, serviceId, staffId \| "any", start: ISO, firstName, lastName, email, phone?, note?, clientTimezone? }` | `{ ok: true, bookingId, next: "confirmed" \| "pay" }` or `{ ok: false, code: "SLOT_TAKEN", alternatives: Slot[] }` or `{ ok: false, code: "VALIDATION", fieldErrors }` |
| `GET /b/{slug}/pay/{bookingId}` | booking ID | pay page: key ID, order ID, amount and hold time for Checkout |
| action `reportPayment` | `{ slug, bookingId, paymentId, signature }` | `{ ok }` once the signature matches our stored order ID; the page then polls `getBookingStatus(bookingId)`. Never confirms a booking |
| action `rescheduleBooking` | `{ slug, token, start, staffId? }` | `{ ok, booking }` or `SLOT_TAKEN` / `OUTSIDE_POLICY` |
| action `cancelBooking` | `{ slug, token }` | `{ ok, refunded: boolean }` or `OUTSIDE_POLICY` |
| action `requestManageLinks` | `{ slug, email }` | always `{ ok: true }` |
| `GET /b/{slug}/m/{token}/appointment.ics` | manage token | `text/calendar` |
| `GET /b/{slug}/m/{token}/emails` | manage token | this booking's `email_log` rows (client outbox view) |
| `GET /api/outbox/{emailId}/ics?t={token}` | manage token, or dashboard session with access to that booking | the stored `ics` text, `text/calendar`, `appointment.ics` |

### Dashboard (all server actions; every one calls `requireRole(tenantId, role)` then `withTenant`)
| Action | Role | Notes |
| --- | --- | --- |
| `upsertService`, `archiveService` | owner | Zod schema mirrors F3 |
| `upsertStaff`, `setStaffServices`, `archiveStaff` | owner | plan limit check (F22) |
| `setWorkingHours(staffId, ranges[])` | owner | replaces the week |
| `setBreaks`, `addTimeOff`, `removeTimeOff` | owner, or staff for self | returns conflicts (F24) |
| `createDashboardBooking` | owner, staff for self | same `lib/booking/create` |
| `setBookingStatus(id, status)` | owner, staff for own | completed, no_show, canceled |
| `listBookings(filters)`, `listClients(q)` | owner; staff sees own | server-paginated |
| `getStats(range)` | owner | |
| `updateTenantSettings` | owner | accent contrast check |
| `startSubscription(plan)` | owner | creates the Razorpay subscription, returns its ID and the key ID for Checkout |
| `changePlan(plan)` | owner | updates the subscription; `{ ok: false, code: "UPDATE_REFUSED" }` leads to a new one (F16.4), which the server itself marks as the replacement |
| `reportCheckout(...)`, `subscriptionState(id)` | owner | after Checkout: was our subscription really paid (signature, else asked of Razorpay), and has the webhook made it live yet. Neither changes the plan |
| `cancelPlan()` | owner | at the end of the paid month |
| `listInvoices()` | owner | read from Razorpay, not stored |
| `listOutbox(filters)`, `getOutboxEmail(id)` | owner; staff for own bookings | `email_log` rows, 25 per page; plus latest `job_runs` per job |

### Webhook and scheduled jobs
| Route | Auth | Does |
| --- | --- | --- |
| `POST /api/razorpay/webhook` | `X-Razorpay-Signature` on the raw body (`request.text()`) | see "Webhook handling" below |
| `POST /api/cron/reminders` | `Bearer CRON_SECRET`, constant-time compare | PRD F11: claims up to 50 due bookings, writes reminder emails (not on Starter), returns `{ processed, more }` |
| `POST /api/cron/expire-holds` | same | sets `expired` where `pending_payment` and `hold_expires_at < now()`; retries refunds for `refund_due` bookings |
| `POST /api/cron/reset-demo` | same | reseeds the two `is_demo` tenants for today (keeping visitors' bookings of the last 24 hours), deletes visitor uploads from Blob, cancels visitors' test subscriptions, trims `email_log` (500 per tenant) and `job_runs` (30 days) |

Every job runs through `runJob(name, fn)`, which writes the `job_runs` row, catches errors (logged, `ok = false`, 500 returned so the workflow run shows red) and never exposes details in the response.

### Webhook handling

1. Read the raw body, check the signature in constant time. Missing or wrong: 400, nothing stored.
2. In one transaction: insert the `payment_events` row and apply the event. If the ID is already there and processed, return 200 and stop. If applying fails, the transaction rolls back, the error is recorded separately, and the route returns 500 so Razorpay sends the event again.
3. Calls to Razorpay (refunds, cancelling a replaced subscription) happen after the commit, never inside the transaction, and are safe to repeat.
4. Answer within 5 seconds; Razorpay treats anything slower as failed. It retries for 24 hours, then turns the webhook off.
5. Events handled: `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`, and the seven subscription events in PRD F16.7. Any other type gets a 200 and is ignored.
6. Order is not guaranteed. Deposit handlers look only at the booking's current state; subscription handlers go by the subscription's own status in the event, ignore events older than the last one applied to that subscription (`billing_subscriptions.event_at`; `billing_event_at` is the current one's), never bring back one that has ended, and record but don't act on events for a subscription that isn't the tenant's current one, unless it is newer and `active`: then it takes over (`activated` or `charged`, whichever comes first).

Razorpay can't reach localhost. Locally and in tests, `pnpm webhook:send` and the test helper build the same JSON and sign it with the local webhook secret.

### Schedule design (`.github/workflows/schedules.yml`)

```yaml
on:
  schedule:
    - cron: "17 * * * *"   # hourly: reminders, expire-holds
    - cron: "0 9 * * *"    # nightly: reset-demo (3:00 or 4:00 AM in Austin)
  workflow_dispatch:
    inputs: { job: { type: choice, options: [reminders, expire-holds, reset-demo] } }
jobs:
  call:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - run: ./scripts/call-job.sh   # curl -fsS -X POST "$APP_URL/api/cron/$JOB" -H "Authorization: Bearer $CRON_SECRET"; repeats while more=true, max 5
        env: { APP_URL: "${{ secrets.APP_URL }}", CRON_SECRET: "${{ secrets.CRON_SECRET }}" }
```

- Which jobs run is chosen from `github.event.schedule` (the hourly line runs two jobs, the nightly line one).
- Free: public repo, about 1 minute of runner time per call. Scheduled workflows run only on the default branch.
- GitHub may start scheduled runs late and disables them after 60 days without repository activity. Jobs are window-based so late runs catch up, and the outbox footer shows the last run so a stopped schedule is visible.
- Each hourly run wakes the Neon database for a few minutes before it scales back to zero: roughly 2 hours of awake time a day at the smallest compute size, inside the free monthly compute allowance (check the current number).

## 6. External services

Every service is on a free plan. Razorpay stays in test mode.

| Service | Used for | Free tier notes (check current limits) |
| --- | --- | --- |
| Vercel Hobby | Hosting on `slatehour.vercel.app` | Non-commercial use; short function time limits (jobs batch 50 at a time); cron not used |
| Neon free | Postgres | About 0.5 GB storage (the seed uses about 15 MB and a full outbox under 60 MB; DEMO_DATA.md section 4); scales to zero when idle, so the first request after a pause is slower |
| Razorpay test mode | Deposits, refunds, subscriptions | Free; test cards only; test keys don't need a live website. Subscriptions may need "Flash Checkout" turned on, and USD needs International payments (`pnpm razorpay:check` tries both). Saved test cards last 3 days, so later monthly test charges fail. Webhooks need a public URL on port 80 or 443 |
| Vercel Blob free tier | Tenant logo and cover uploads (F17) | Small storage allowance; uploads capped at 200 / 400 KB and deleted by the nightly reset in demo |
| Resend free | Optional copies of emails to the developer's own address | About 100/day; without a verified domain it delivers only to the account owner's address, so the app never sends to anyone else |
| GitHub Actions | CI and the scheduled jobs | Free for public repos |

## 7. Environment variables

| Name | Example | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgres://slatehour_app:…@…/slatehour` | App role, pooled |
| `DATABASE_ADMIN_URL` | `postgres://owner:…@…/slatehour` | Migrations and seed only; never used by the app at runtime |
| `BETTER_AUTH_SECRET` | 32+ random characters | Required. Signs session cookies and hashes; passed to Better Auth explicitly, so its built-in development secret is never used |
| `BETTER_AUTH_TELEMETRY` | `0` | Telemetry off (also `telemetry: { enabled: false }` in the config) |
| `NEXT_PUBLIC_APP_URL` | `https://slatehour.vercel.app` | Base for every link in pages, emails and ICS files |
| `EMAIL_DELIVERY` | `outbox` | `outbox` (default: log only) or `owner-copy` (also send a copy to `OWNER_INBOX`) |
| `OWNER_INBOX` | your Resend account address | The only address Resend may deliver to without a domain; required for `owner-copy` and magic-link sign-in |
| `RESEND_API_KEY` | `re_…` | Optional; without it, outbox only and demo sign-in only |
| `EMAIL_FROM` | `Slatehour <onboarding@resend.dev>` | Resend's own onboarding sender, usable without a domain |
| `RAZORPAY_KEY_ID` | `rzp_test_…` | env.ts rejects anything starting `rzp_live_`. Not a secret: the pay page hands it to Checkout |
| `RAZORPAY_KEY_SECRET` | from the Razorpay dashboard | Server only. Has no test or live prefix, so the key ID is what gets checked |
| `RAZORPAY_WEBHOOK_SECRET` | random 32 bytes | Chosen by us, entered in the Razorpay dashboard; different from the key secret |
| `RAZORPAY_PLAN_STUDIO`, `RAZORPAY_PLAN_PRACTICE` | `plan_…` | From `scripts/razorpay-setup.ts` (`pnpm razorpay:setup`) |
| `BILLING_CURRENCY`, `BILLING_AMOUNT_STUDIO`, `BILLING_AMOUNT_PRACTICE` | `INR`, `250000`, `680000` | The test plans' currency and monthly amounts in its smallest unit (PRD section 13 item 6). Optional; these are the defaults |
| `CRON_SECRET` | random 32 bytes | Also stored as a GitHub Actions secret; sent as Bearer by `schedules.yml` |
| `TOKEN_PEPPER` | random 32 bytes | Manage token hashing |
| `BLOB_READ_WRITE_TOKEN` | from Vercel | Vercel Blob (free tier) for logo and cover uploads; without it, uploads are disabled and seeded images are used. The adapter isn't written yet: `@vercel/blob` isn't installed, so uploads are off even with a token until deploy time (`lib/uploads/storage.ts`) |
| `UPLOADS_DIR` | a folder | Tests only: stands in for Blob. Refused unless `NEXT_PUBLIC_APP_URL` is localhost |
| `REPO_URL` | `https://github.com/…/slatehour` | Optional, read at build time. Shows a link to the code in the home page footer; without it there is no link |
| `DEMO_MODE` | `true` | Demo sign-in, banner, nightly reset. Set it for the build too: home, the styleguide and the 404 are made then |

GitHub Actions secrets: `APP_URL` (the live `*.vercel.app` URL) and `CRON_SECRET` (same value as in Vercel).

## 8. Security

- Tenant isolation: RLS (section 4) plus `requireRole` in every action plus 404 on foreign IDs. RLS is the safety net if app code forgets a filter.
- Manage tokens: 32 random bytes, base64url, only the peppered hash stored, compared in constant time, 30-day post-appointment expiry.
- Payments: webhook and Checkout signatures verified in constant time, events stored for idempotency, bookings and plans confirmed only from webhooks, amounts computed on the server from the service row (never from the client).
- Rate limits: booking creation 10/hour per IP, find-my-booking 3/hour per email and 20/hour per IP, sign-in emails 5/hour per email, bookings made from the dashboard 60/hour and plan checkouts 10/hour per visitor (the demo sign-in is open to everyone).
- Server actions validate input with Zod and check the origin (Next.js does this; one origin only, the `*.vercel.app` address).
- Uploaded pictures: judged by their bytes; an SVG is rewritten from an allow-list, a PNG or JPEG keeps only its picture data. Served from `/b/{slug}/media/{file}` only while the business's row names that file, with the exact type, `nosniff` and `default-src 'none'; sandbox`. Never put into a page as markup.
- Scheduled job routes accept `POST` with the Bearer secret only, compared in constant time; they take no input that changes what they do.
- Demo outbox: the dashboard view checks role and RLS; the client view needs the manage token and shows one booking only. Email HTML is shown in an `iframe` with `sandbox` (no scripts, no same-origin) via `srcdoc`. Emails holding manage links for other bookings (F21) never appear on public pages.
- Email delivery: `lib/email/send.ts` refuses any recipient other than `OWNER_INBOX` (unit test), so a typo in config can't email a visitor's address.
- Headers: the CSP is built in `lib/security/csp.ts` and set by `src/proxy.ts`, which does nothing else. Pages under `/b/{slug}`, `/dashboard` and `/signin` are made per request and carry a nonce; the pages built ahead (home, terms, privacy, styleguide) can't have one, so their scripts are allowed inline, and they show no visitor's data. Razorpay's hosts are allowed on the pay and billing pages only. The rest (`nosniff`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, HSTS) are in `next.config.ts`.
- Those pages also carry one small inline script (`components/early`). It keeps a tap made before the app runs, on controls marked `data-early` (people, days, times, sign-in, pay, forms that need a script), and hands it over once that control works. A tap counts as answered when its handler calls `preventDefault`, so none runs twice. It also stops the browser from sending such a form by itself, which would put its fields into the address.
- Unknown addresses under `/b/{slug}` and `/dashboard/{slug}` have their own `[...rest]` page, so their 404 is made per request and gets the nonce. The shared `not-found.tsx` must stay static: a request-time call in it makes every page dynamic, the home page included.
- `pnpm check:secrets` looks for key shapes and this machine's own secret values in the browser files and in every git object; it prints names and places, never values.
- PII: client emails and phones only; no health data; demo tenants wiped nightly. Logs never contain tokens or full emails (mask `l***@example.com`).
- Secrets in Vercel env only; `.env` git-ignored; `env.ts` fails the build if a required var is missing.

## 9. Testing strategy

| Layer | Tool | What |
| --- | --- | --- |
| Unit | Vitest | Availability engine (DST days, buffers, breaks, time off, notice, horizon, any-staff merge), policy checks, money formatting, ICS builder, token hashing, accent contrast |
| Integration | Vitest + Postgres 17 (Docker locally, service container in CI) | RLS isolation (including `email_log` and the manage token under another tenant's path), exclusion constraint and 10-way race, hold expiry, webhook idempotency and signature rejection (events signed by a test helper with HMAC SHA-256), out-of-order subscription events, payment after the hold expired (slot free and slot gone), refund retry, reminders idempotency with two overlapping runs, cron secret rejection, stats against fixture tenant |
| E2E | Playwright | Book without deposit; book with deposit (webhook simulated by a test-only helper that posts a signed event, so tests don't drive Razorpay's checkout window); open the confirmation email and download the ICS from the outbox; reschedule and see SEQUENCE 1; cancel outside policy; owner calendar actions; staff sees own column; plan upgrade via simulated webhook |
| Accessibility | `@axe-core/playwright` | Zero serious/critical issues on booking pages, manage page and dashboard Today |
| Performance | Lighthouse, run by hand on `/`, `/b/juniper-row`, `/b/stonecrop` | Targets from PRD section 10; numbers in PERFORMANCE.md |

Coverage gates in Vitest config: `lib/availability` 95% lines/branches, `lib/booking` 90%.

Named DST tests (both demo zones): 2026-03-08 spring forward, 2026-11-01 fall back, 2027-03-14, 2027-11-07; plus a client viewing Chicago slots from `Asia/Kolkata` and `America/Los_Angeles`.

## 10. Deployment

1. Neon free project with `main` branch; create `slatehour_app` role via migration `0002`.
2. Vercel Hobby project from the public GitHub repo; env vars from section 7; `NEXT_PUBLIC_APP_URL` set to the `*.vercel.app` address. No domain.
3. `pnpm db:migrate` is run by hand with `DATABASE_ADMIN_URL`, before a deploy that needs it (never in the Vercel build).
4. Create Razorpay test keys and put them into Vercel. Run `scripts/razorpay-setup.ts` once in test mode; set the plan IDs.
5. In the Razorpay dashboard, in test mode: add the webhook `https://slatehour.vercel.app/api/razorpay/webhook` with the events listed in section 5, and its secret. The eleven events: `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`, `subscription.activated`, `subscription.charged`, `subscription.updated`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`. Other apps may use the same Razorpay account: their events get a 200 and are ignored.
6. GitHub Actions secrets `APP_URL` and `CRON_SECRET`; run `schedules.yml` once by hand for each job and check the outbox footer shows the runs. No `vercel.json` crons.
7. Resend (optional): API key only, sender `onboarding@resend.dev`, `OWNER_INBOX` set to the account's own address. No domain to verify.
8. `pnpm seed` against production with `DEMO_MODE=true`.

## 11. Cost

**Nothing to run as specified.** Vercel Hobby (with Blob's free tier), Neon free, Razorpay test mode, Resend free (optional) and GitHub Actions on a public repo. No domain, no paid plan.

### Later

| Upgrade | Rough cost | What it adds |
| --- | --- | --- |
| A domain (`.dev` or `.com`) | ~$10–15 / year | Real email to clients through Resend (verified domain), tenant subdomains (`juniper-row.your-domain`, rewritten to `/b/juniper-row` by middleware with a wildcard domain on Vercel), a nicer demo URL |
| Payouts to each tenant (a marketplace product such as Razorpay Route; check it supports the tenant's country) | Per-payment fees in live mode | Deposits paid out to each business, with a platform fee |
| Vercel Pro | Monthly | Commercial use, longer function time, sub-daily Vercel cron if wanted |
| SMS reminders (e.g. Twilio) | Per message | Text reminders next to the email ones |

The code is ready for the domain: links come from `NEXT_PUBLIC_APP_URL`, `EMAIL_DELIVERY` gains a `live` value, and tenancy already flows from one resolved tenant ID. Payouts would be a new method on the payment provider.

## 12. Scaling notes

- Availability is computed per request from a small working set (one tenant, one service, up to 14 days); it scales with tenants horizontally. Cache per (tenant, service, staff, day) and bust on any booking or schedule change.
- The exclusion constraint keeps correctness under any concurrency; no distributed lock needed.
- Move reminders to a queue (Upstash QStash or Inngest, both with free tiers) when volume or precision matters.
- Real payouts to tenants need a marketplace payments product: see Later above.
- At larger scale: read replicas for the dashboard, partition `bookings` by month, archive `email_log` and `booking_events`.
- Custom domains per tenant (e.g. `book.junipersalon.com`) via the Vercel Domains API, after the root domain in Later.
