# PRD: Slatehour, multi-tenant appointment booking with online payments

What Slatehour does and the rules it follows. Comments in the code cite these sections (F5.6, F9.7).

## 1. Overview

Slatehour is an appointment booking product for small service businesses. Each business (a tenant) gets its own booking page, its own staff, services, hours and branding. Clients book without an account, can pay a deposit with Razorpay Checkout, and manage their booking from a link in the confirmation email. Owners run their day from a calendar dashboard and pay Slatehour a monthly plan through Razorpay Subscriptions.

It is a portfolio project. It runs in Razorpay test mode with two fictional tenants, each on a path of the free Vercel address (`/b/juniper-row`, `/b/stonecrop`):

| Tenant | Type | Place | Time zone | Accent |
| --- | --- | --- | --- | --- |
| Juniper Row Salon | Hair, color and skin | Austin, Texas | America/Chicago | Brick |
| Stonecrop Physical Therapy | Physical therapy and sports massage | Portland, Oregon | America/Los_Angeles | Deep teal |

Full business details are in DEMO_DATA.md.

**Free plans only.** Everything here runs on free tiers. There is no domain, so tenants live on paths rather than subdomains, emails appear in an in-app demo outbox instead of reaching clients, and scheduled jobs run from GitHub Actions. Paid upgrades are listed under "Later" in ARCHITECTURE.md section 11.

## 2. The problem

Small service businesses lose time and money to phone tag, double bookings and no-shows. Off-the-shelf tools work, but agencies and founders often need their own booking product: white-labelled, with their own pricing, data and rules. Building one well is harder than it looks. The hard parts are the availability maths (buffers, breaks, time off, time zones, daylight saving), stopping two people taking the same slot, keeping each business's data separate, and getting payment webhooks right.

This project shows those hard parts done properly, in code you can read.

## 3. Who this is for

| Role | Who | Main jobs |
| --- | --- | --- |
| Owner | Dana at Juniper Row, Hannah at Stonecrop | Set up services, staff and hours; see the day; handle changes; check numbers; manage the plan |
| Staff | Marisol, Teo, Ben, Ruth and others | See their own day; mark bookings completed or no-show; set their own breaks and time off |
| Client | Public visitors | Find a time, book, pay a deposit if asked, add to calendar, reschedule or cancel |

## 4. Goals and non-goals

### Goals
1. A client can book a real open slot in under 60 seconds on a phone.
2. The same slot can never be booked twice, proven by a database constraint and a concurrency test.
3. One tenant can never read or change another tenant's data, proven by tests at the database and API level.
4. Availability is correct across time zones and DST changes, proven by unit tests on the exact transition dates.
5. Razorpay deposits and subscriptions work end to end in test mode, with signed, idempotent webhooks that can arrive late, twice or out of order.
6. Two tenants look clearly different on their booking pages while sharing one codebase.
7. The repo reads like production code: typed, tested, documented.
8. It runs on free plans: no domain, no paid service, no paid plan. A visitor can still see every email the app sends, in the demo outbox.

### Non-goals
- Real payments, live Razorpay keys or payouts to tenants (Later).
- A custom domain, tenant subdomains, or email delivered to real client inboxes (all need a paid domain: Later).
- Insurance billing, clinical notes or any health records (Stonecrop is a demo; no health data is collected).
- Native mobile apps. The web app is mobile-first instead.
- Two-way Google/Outlook calendar sync (ICS files only).
- SMS reminders.
- Multi-location tenants, group classes, packages or memberships.
- A tenant self-signup marketing funnel beyond one page and a pricing table.

## 5. User stories

Client
- C1. As a client, I pick a service and see the next open times so I can book without calling.
- C2. As a client, I choose a specific staff member or "anyone available".
- C3. As a client in another time zone, I can see times in my own zone so I don't turn up an hour late.
- C4. As a client, I pay a deposit when the service needs one and get a receipt.
- C5. As a client, I get a confirmation email with a calendar file. (In the demo, I read it in the demo outbox.)
- C6. As a client, I get a reminder the day before. (In the demo, it appears in the outbox within the hour it is due.)
- C7. As a client, I reschedule or cancel from a link, within the business's policy.
- C8. As a client who lost the email, I can ask for my manage links again by entering my email.

Owner
- O1. As an owner, I set services with duration, price, buffer and deposit.
- O2. As an owner, I add staff and choose which services each one offers.
- O3. As an owner, I set weekly working hours and breaks per staff member, and add time off.
- O4. As an owner, I see today and this week on a calendar, by staff member.
- O5. As an owner, I see and search all bookings and clients.
- O6. As an owner, I mark a booking completed or no-show, or cancel it.
- O7. As an owner, I see bookings, revenue and no-show rate for a period.
- O8. As an owner, I choose a plan, pay for it, change or cancel it, and see my invoices.
- O9. As an owner, I set my logo, accent colour, cancellation window and booking rules.

Staff
- S1. As staff, I see only my own calendar and bookings by default.
- S2. As staff, I set my own breaks and time off.
- S3. As staff, I mark my bookings completed or no-show.

Visitor to the demo
- V1. As a demo visitor, I can sign in as the demo owner or staff with one click, try everything, and see the emails that would have been sent.
- V2. As a demo visitor who just booked, I can open the confirmation, change and cancellation emails for my booking, with the calendar file, from the confirmation page.

## 6. Features (MoSCoW)

| # | Feature | Priority |
| --- | --- | --- |
| F1 | Tenant routing by path (`/b/{slug}`) | Must |
| F2 | Tenant isolation (tenant_id everywhere, Postgres RLS, tests) | Must |
| F3 | Services, staff, staff-service links | Must |
| F4 | Working hours, breaks, time off | Must |
| F5 | Availability engine (buffers, notice, horizon, time zones, DST) | Must |
| F6 | Public booking flow without an account | Must |
| F7 | Double-booking prevention (exclusion constraint plus transaction) | Must |
| F8 | Magic-link manage page: reschedule and cancel within policy | Must |
| F9 | Deposits with Razorpay Checkout (test mode) | Must |
| F10 | Confirmation, change and cancel emails with ICS | Must |
| F11 | 24-hour reminders and other jobs via a GitHub Actions hourly schedule | Must |
| F12 | Owner and staff sign-in, roles | Must |
| F13 | Dashboard: day and week calendar | Must |
| F14 | Dashboard: bookings list, booking detail, clients | Must |
| F15 | Dashboard: stats (bookings, revenue, no-shows) | Must |
| F16 | Subscription plans with Razorpay Subscriptions, webhooks, our own billing page | Must |
| F17 | Tenant branding (logo, accent, cover image) | Must |
| F18 | Demo mode: banner, one-click demo sign-in, nightly reset | Must |
| F31 | Demo outbox: every email per tenant, with its ICS attachment | Must |
| F19 | /styleguide page | Must |
| F20 | Client time zone toggle on the booking page | Should |
| F21 | "Find my booking" (resend manage links) | Should |
| F22 | Plan limits enforced (staff count, deposits) | Should |
| F23 | Refund deposit automatically on in-policy cancel | Should |
| F24 | Time-off conflict warning (lists bookings it overlaps) | Should |
| F25 | Booking audit log on booking detail | Should |
| F26 | Drag to reschedule on the dashboard calendar | Could |
| F27 | Payouts, so deposits go to each tenant | Won't (Later) |
| F28 | Busiest hours heatmap on stats | Could |
| F29 | Second display font choice per tenant | Could |
| F30 | SMS reminders, calendar sync, multi-location, packages | Won't (this version) |
| F32 | Custom domain, tenant subdomains, real email to clients | Won't (Later, with a domain) |

## 7. Requirements and acceptance criteria

### F1. Tenant routing
Each tenant has a unique `slug`. Every public tenant page lives under `/b/{slug}` on the one free address (`slatehour.vercel.app` or similar). There are no subdomains and no custom domain (see "Later" in ARCHITECTURE.md section 11).

1. `/b/juniper-row` and `/b/stonecrop` render each tenant's booking home; every public step (book, details, pay, confirmed, find, manage, booking emails) is a child of `/b/{slug}`.
2. The layout at `/b/[slug]` resolves the slug once per request through `tenant_public_by_slug` and passes the tenant ID down; no page reads the tenant from anywhere else (no host header, no cookie).
3. Unknown slug returns the styled 404 with status 404.
4. Slugs match `^[a-z0-9-]{3,40}$`; reserved slugs (`www`, `app`, `api`, `admin`, `dashboard`, `signin`, `styleguide`, `b`, `m`) cannot be used by tenants.
5. The dashboard lives at `/dashboard`; the tenant comes from the signed-in membership, never from the URL path.
6. Canonical URLs, Open Graph URLs, ICS descriptions and email links are all built from `NEXT_PUBLIC_APP_URL` plus the path, so moving to a domain later changes one variable.

### F2. Tenant isolation
1. Every tenant-owned table has a non-null `tenant_id` column with a foreign key to `tenants.id` and an index that starts with `tenant_id`.
2. Row-level security is enabled and forced on every tenant-owned table. Policies allow access only where `tenant_id` equals the transaction's `app.tenant_id` setting; unset or empty matches no rows (ARCHITECTURE.md section 4).
3. The app connects as a role that is not the table owner and has no `BYPASSRLS`.
4. All tenant queries go through one helper, `withTenant(tenantId, fn)`, which opens a transaction and runs `set_config('app.tenant_id', $1, true)`.
5. A test signs in as Juniper Row's owner and requests a Stonecrop booking ID through every dashboard route and server action; each returns 404 (not 403, to avoid confirming the ID exists).
6. A database test runs `select * from bookings` inside `withTenant(juniperId)` and gets only Juniper rows; with no tenant set it gets zero rows.
7. A test confirms a manage token for one tenant's booking cannot load from another tenant's path: `/b/stonecrop/m/{juniperToken}` shows the invalid-link page, because the token lookup runs inside `withTenant(stonecropId)`.
8. A test confirms the per-booking email view (`/b/{slug}/m/{token}/emails`) shows only that booking's emails and none from the other tenant.

### F3. Services and staff
1. Service fields: name (2–60 chars), description (0–280), duration 10–480 min in steps of 5, price $0–$5,000, buffer before and after 0–60 min, deposit $0 up to the price, active flag, sort order.
2. Prices are stored as integer cents. Display uses `Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })`.
3. Staff fields: display name, short bio (0–200), active flag, sort order, linked services.
4. Inactive services and staff do not appear on the booking page; their past bookings stay visible in the dashboard.
5. A service with no active staff linked is hidden from the booking page and flagged in the dashboard.

### F4. Working hours, breaks, time off
1. Working hours are weekly, per staff, in the tenant's local time. A day can have up to 3 ranges (split shifts).
2. Breaks are weekly ranges per staff (e.g. lunch 13:00–13:45 Tuesday to Friday).
3. Time off is a date-time range in the tenant's time zone (all-day or partial), stored as UTC.
4. Ranges are validated: end after start, no overlaps within a day.
5. Staff can edit only their own breaks and time off; owners can edit everyone's.

### F5. Availability engine
A pure function in `lib/availability` with no database access.

1. Input: tenant time zone, service (duration, buffers), eligible staff with hours, breaks, time off and existing busy blocks, `now`, date range, step (15 min), minimum notice (tenant setting, default 120 min) and horizon (default 60 days).
2. A slot is valid when the whole block `[start - buffer_before, start + duration + buffer_after)` sits inside a working range and does not overlap a break, time off or another busy block.
3. Slot starts are aligned to the local wall clock (:00, :15, :30, :45).
4. Starts earlier than `now + minimum notice` or later than the horizon are removed.
5. On the spring-forward day (2026-03-08 in both demo zones) a 09:00–17:00 shift yields the same slots as any other day; a range covering 02:00–03:00 loses that hour. Local times that don't exist are never offered.
6. On the fall-back day (2026-11-01) a range covering 01:00–02:00 is counted once by wall clock; no duplicate 01:30 slot is shown.
7. "Anyone available" merges staff: one slot per start time, assigned to the staff member with the fewest bookings that day, then by sort order.
8. 30 days of slots for 5 staff compute in under 50 ms on a laptop (benchmark test).
9. Unit test coverage of `lib/availability` is at least 95% of lines and branches.

### F6. Public booking flow
1. Steps: service, then staff (optional) and time, then details, then deposit (if any), then confirmation. Each step has its own URL so the back button works.
2. The time step shows a 14-day date strip and that day's slots grouped Morning (before 12:00), Afternoon (12:00–17:00) and Evening (after 17:00).
3. Days with no slots are shown disabled, with "No times" as their label for screen readers.
4. Details form: first and last name (required), email (required, validated), phone (optional, US format), note (optional, 280 chars, with the hint "Please don't include medical details").
5. Submitting re-checks the slot on the server. If it was taken, the client sees "That time was just booked. Here are the nearest open times." and up to 3 alternatives.
6. Bookings without a deposit are `confirmed` immediately.
7. The confirmation page shows service, staff, date, time with zone name, address, policy, an "Add to calendar" ICS link, the manage link (in demo mode) and "See the confirmation email" (opens the booking's demo outbox view, F31.2).
8. The booking page passes Lighthouse mobile: Performance 90+, Accessibility 95+.

### F7. Double-booking prevention
1. A Postgres exclusion constraint (btree_gist) stops two active bookings for the same staff with overlapping blocks. Active means `pending_payment` or `confirmed`.
2. Booking creation runs in one transaction: expire stale holds for that staff, re-run availability for the chosen slot, insert.
3. An exclusion violation (SQLSTATE `23P01`) is caught and turned into the "just booked" message from F6.5.
4. An integration test fires 10 parallel booking attempts for the same slot; exactly 1 succeeds and 9 get the "just booked" result.
5. A second test books adjacent slots that touch but don't overlap (one ends 10:00, next block starts 10:00); both succeed.

### F8. Manage page (magic link)
1. Each booking gets a random 32-byte manage token. Only its SHA-256 hash (with a server pepper) is stored.
2. `/b/{slug}/m/{token}` shows the booking and, if allowed, Reschedule and Cancel. The slug in the path scopes the token lookup to that tenant.
3. Self-service is allowed until `start_at - cancellation_window_hours` (Juniper Row 24 h, Stonecrop 48 h). After that, the page explains the policy and shows the business phone number.
4. Rescheduling uses the same time picker, keeps the booking ID, deposit and manage token, increments `ics_sequence` and sends a "Changed" email with an updated ICS.
5. Canceling asks for confirmation, sets `canceled`, frees the slot, and sends a "Canceled" email with an ICS `METHOD:CANCEL`.
6. Tokens stop working 30 days after the appointment.
7. An invalid or expired token shows a plain page with "Find my booking" (F21) and no hint whether a booking exists.

### F9. Deposits with Razorpay Checkout
Razorpay Orders plus Standard Checkout, which opens as a window over our own page. Payment Links are not used: test mode allows only a few of them.

1. If a service has a deposit, submitting details creates the booking as `pending_payment` with `hold_expires_at = now + 30 min`, then a Razorpay Order for the deposit (amount from the service row, automatic capture, tenant and booking IDs in `notes`). The client lands on `/b/{slug}/pay/{bookingId}`.
2. The slot is held while pending; other clients don't see it. The pay page says until when: "We're holding this time until 10:42 AM."
3. "Pay deposit" opens Checkout with the order ID and a `timeout` set to the seconds left on the hold. Closing the window or a failed card keeps the hold; the client can try again on the same order.
4. When Checkout reports success, the server checks its signature (HMAC SHA-256 of `order_id|payment_id` with the key secret, using the order ID from our own row). That only moves the page to "Confirming your payment…", which polls every 2 s for up to 20 s. It never confirms the booking.
5. The `order.paid` webhook confirms: booking `confirmed`, `deposit_status = paid`, payment ID stored, confirmation email sent. `payment.failed` is written to the audit log only.
6. Razorpay orders don't expire, so our own `hold_expires_at` frees the slot: the hold passing with no payment sets `expired`.
7. **Payment after the hold expired.** An `order.paid` for an `expired` booking tries to confirm it again in one transaction. If the start is still ahead and the exclusion constraint allows it, the booking is confirmed as normal. If the slot has gone, the booking stays `expired`, the deposit is refunded in full, and the page says "That time was taken while you were paying. We've refunded your deposit in full," with up to 3 alternatives. A payment for a canceled booking is refunded the same way (all tested).
8. The page says "Demo: no real payments. Use test card 4100 2800 0000 1007, any future date, any CVV. On the test bank page, press Success (or Failure, to see a declined payment)." next to the pay button. This Indian test Visa works on USD orders. The test bank page shows Success and Failure buttons, not a code field.
9. In demo mode Checkout is prefilled, and where Razorpay allows it locked, with a fictional email and phone number, never the ones the visitor typed, so Razorpay has no real person to write to.
10. Webhook handling is idempotent: each `x-razorpay-event-id` is stored once; a replayed event changes nothing (tested). Events can arrive in any order, so no handler relies on an earlier one having run (tested).

### F10. Emails and ICS
1. Emails: booking confirmed, booking changed, booking canceled, reminder, manage links (F21), owner "new booking" notice.
2. Templates are React Email components using the tenant's name, logo and accent.
3. Confirmed and changed emails attach `appointment.ics` with `UID = {bookingId}@slatehour`, `SEQUENCE`, `DTSTART`/`DTEND` in UTC, `LOCATION`, `ORGANIZER` set to the tenant, and a description with the manage link.
4. The ICS imports correctly into Google Calendar, Apple Calendar and Outlook (checked by hand).
5. Every email is rendered once and saved to `email_log` (HTML, plain text, subject, recipient, kind, and the exact ICS text if attached) before any delivery is attempted. The demo outbox (F31) reads from there.
6. Delivery is set by `EMAIL_DELIVERY`: `outbox` (default: nothing leaves the app) or `owner-copy` (a copy also goes through Resend to `OWNER_INBOX`, the developer's own Resend account address, to check rendering and ICS import in real mail apps). Without a verified domain Resend only delivers to that address, so no other recipient is ever attempted (tested).
7. Subjects and bodies contain no emoji; the from name is the tenant ("Juniper Row Salon via Slatehour").

### F11. Reminders and scheduled jobs
Vercel Hobby cron runs at most once a day, so no job relies on it. One GitHub Actions workflow (`.github/workflows/schedules.yml`) calls protected API routes on a schedule. It is free because the repo is public.

1. Jobs: `reminders` and `expire-holds` hourly (cron `17 * * * *`, off the top of the hour when GitHub's queue is busiest); `reset-demo` nightly at 09:00 UTC (3:00 or 4:00 AM in Austin). Each job can also be run by hand (`workflow_dispatch`).
2. Each job is `POST /api/cron/{job}` with `Authorization: Bearer {CRON_SECRET}`. The secret is compared in constant time; a missing or wrong secret returns 401 and does nothing (tested). `GET` returns 405.
3. Reminders: a reminder is due for each `confirmed` booking that starts within the next 24 h, has `reminder_sent_at` null, and was created more than 24 h before its start. The query is window-based, so a late or skipped run (GitHub schedules can start minutes late) still sends every reminder at the next run.
4. Each booking is claimed with `update ... set reminder_sent_at = now() where id = $1 and reminder_sent_at is null returning id` before its email is written, so two overlapping runs send one email (tested).
5. A run handles at most 50 bookings and returns `{ processed, more }`; the workflow repeats the call while `more` is true, up to 5 times, so no single request nears the Hobby function time limit.
6. Every run writes a `job_runs` row (job, start, finish, processed, ok, error). The dashboard outbox shows "Reminders last ran 14 minutes ago (3 sent)" so a visitor can see the schedule working.
7. Holds don't depend on the hourly sweep: availability treats `pending_payment` rows with `hold_expires_at < now()` as free, and `createBooking` expires stale holds in its own transaction. The `expire-holds` job only tidies statuses.

### F12. Sign-in and roles
1. Auth is Better Auth (free, open source, sessions stored in our own Postgres, telemetry off). In demo mode visitors use the one-click sign-in in item 4. The email magic link (Resend) works without a domain only for the developer's own address, which is enough for the one real account; magic-link emails are never written to the demo outbox. If `RESEND_API_KEY` is unset, magic-link sign-in is hidden and demo sign-in still works.
2. A user can belong to more than one tenant; a tenant switcher appears only then.
3. Roles: `owner` (everything for that tenant), `staff` (own calendar and bookings; read-only services; own breaks and time off). Checks happen on the server in every action.
4. In demo mode, the sign-in page has "Sign in as Dana (owner, Juniper Row)", "Sign in as Marisol (staff, Juniper Row)" and "Sign in as Hannah (owner, Stonecrop)". These buttons exist only when `DEMO_MODE=true`.

### F13. Calendar
1. Day view: one column per staff, 15-minute rows from the earliest start to the latest end of that day's hours, booking blocks showing client, service and status. Buffers shown as hatched strips.
2. Week view: one staff member or all staff, 7 columns.
3. A line marks the current time in the tenant's zone.
4. Clicking a booking opens a side panel with details and actions (complete, no-show, cancel, open full record).
5. Owners can create a booking from the dashboard by clicking an empty slot (same server logic as F6/F7).
6. Day view loads in under 1 s with 60 bookings.

### F14. Bookings list and clients
1. Bookings table: date, time, client, service, staff, status, deposit; filter by date range, staff, status; search by client name or email; 25 per page, server-side.
2. Booking detail: all fields, audit log (F25), actions.
3. Clients list: name, email, phone, visits, last visit, no-shows; search; client detail with booking history.
4. Clients are unique per tenant by lower-cased email.

### F15. Stats
1. Period picker: this week, last 7 days, this month, last 30 days, custom.
2. Numbers: bookings (confirmed + completed + no-show), service revenue (sum of `price_cents` for completed bookings), deposits collected (paid minus refunded), no-show rate (no-show / (completed + no-show)), cancellations.
3. Each number shows the change against the previous period of the same length.
4. A bar chart of bookings per day and a table of revenue by service and by staff.
5. Definitions are shown in a "How these are counted" note under the numbers.
6. Stat queries have unit tests against a fixture tenant with known totals.

### F16. Subscription billing
1. Plans: Starter (free, 1 staff, no deposits), Studio ($29/month, up to 5 staff, deposits, reminders), Practice ($79/month, up to 15 staff, everything in Studio).
2. Subscribing creates a Razorpay Subscription for the plan (monthly, tenant ID in `notes`, `customer_notify` off) and opens Checkout with its ID. A tenant with no Razorpay subscription, such as a freshly seeded one, always starts here.
3. Razorpay has no hosted customer portal, so "Manage billing" is our own page at `/dashboard/billing`: current plan and status, next charge date, change plan, cancel, and a list of invoices fetched from Razorpay.
4. **Change plan** updates the subscription through the API: an upgrade now (Razorpay charges the difference), a downgrade at the end of the paid month. Razorpay refuses updates for domestic (Indian) cards and UPI, and unless the subscription is `authenticated` or `active`. When it refuses, the page says why and offers to start the new plan as a new subscription; the old one is canceled when the new one becomes active.
5. **Cancel** takes effect at the end of the paid month; the page says until when the plan runs. The tenant then moves to Starter.
6. **Card.** Razorpay offers a card change only through a link in its own email, which the demo can't receive. When a charge fails, the page offers "Pay with another card", which starts a new subscription as in item 4.
7. Webhooks handled: `subscription.activated`, `subscription.charged`, `subscription.updated`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`. An event older than the last one applied to that subscription is stored but changes nothing (tested), because Razorpay doesn't promise order.
8. Status mapping: `active` stays `active`; `pending` and `halted` become `past_due`; `cancelled`, `completed` and `expired` become `canceled` with plan Starter. `created` and `authenticated` change nothing.
9. `tenants.plan` and `subscription_status` change only from webhooks, never from the browser's success callback or an API response.
10. `past_due` shows a banner in the dashboard; booking pages keep working for 7 days, then show "Online booking is paused. Please call {phone}."
11. Webhook signatures (`X-Razorpay-Signature`, HMAC SHA-256 with the webhook secret) are verified against the raw request body in constant time; unsigned or wrongly signed requests return 400 (tested).

### F17. Tenant branding
1. Settings: logo (SVG or PNG, max 200 KB), accent colour, optional cover image (max 400 KB), business phone, address, short intro (0–400 chars). Uploads go to Vercel Blob's free tier; seeded logos and covers ship in `public/`. In demo mode, visitor uploads are deleted by the nightly reset (and never kept longer than 24 h). SVG uploads are sanitised before storing.
2. The accent is checked for 4.5:1 contrast against the paper colour; if it fails, the form says so and suggests the nearest passing shade.
3. The booking page sets `--tenant-accent` and `--tenant-accent-ink` from settings; nothing else in the theme changes per tenant.
4. Each tenant has its own favicon (generated from the logo) and Open Graph image.

### F18. Demo mode
1. `DEMO_MODE=true` shows a thin banner on every page: "Demo with fictional businesses. No real payments. Emails go to the demo outbox, not to inboxes."
2. The nightly `reset-demo` job (F11) reseeds both demo tenants, removes visitor-made bookings older than 24 h, and trims `email_log` to the last 500 emails per tenant.
3. Destructive owner actions in demo (delete staff, change plan to Starter) are allowed but reset nightly. The reset also cancels any test subscription a visitor started and puts the seeded plan back.

### F31. Demo outbox
There is no domain, so the app cannot email clients. Instead, every email it would send is kept and shown in the app, exactly as it would arrive.

1. Tenant outbox at `/dashboard/outbox` (owner and staff; staff see emails for their own bookings): every email for the signed-in tenant, newest first, grouped by day, 25 per page. Rows show time, kind (Confirmed, Changed, Canceled, Reminder, Manage links, New booking), recipient name and subject. Filter by kind, search by client name or email.
2. Per-booking view at `/b/{slug}/m/{token}/emails`, linked from the confirmation page ("See the confirmation email") and the manage page. It shows only that booking's emails and needs the manage token, so visitors see their own emails and nobody else's.
3. Email detail: From, To, Date, Subject, the rendered HTML in a sandboxed `iframe` (`srcdoc`, no scripts, no same-origin), a "Plain text" toggle, and a line stating the delivery: "Not sent: demo outbox only" or "Copy sent to the developer's inbox".
4. ICS attachment: every email that carried `appointment.ics` shows it as an attachment with a Download link (`/api/outbox/{emailId}/ics`, same access rules as the view) and a summary of what's inside: METHOD, UID, SEQUENCE, start and end in the tenant's zone, LOCATION. The downloaded file is byte-identical to the stored attachment (tested), and a reschedule shows SEQUENCE going up by one.
5. Emails appear in the outbox within 2 s of the action that caused them (booking, webhook, cancel); reminders appear after the next hourly run.
6. The outbox footer shows the last run of each scheduled job from `job_runs`.
7. Emails from tenant A never appear in tenant B's outbox (RLS on `email_log`; integration test). Auth magic-link emails are never stored in the outbox.
8. Empty state: "No emails yet. Book an appointment and the confirmation will appear here," with a link to the tenant's booking page.

### F19. /styleguide
1. Renders every token and component listed in DESIGN.md with all states.
2. Shows both tenant accents applied to the booking components side by side.

### F20–F25 (Should)
- F20 Time zone toggle: detects the browser zone; if it differs from the tenant's, shows "Times are in Central Time. Show in Pacific Time?"; the choice is stored in `client_timezone` and used in emails as a second line.
- F21 Find my booking: email field; always answers "If we have bookings for that email, we've sent the links." Rate-limited to 3 per email per hour. In demo mode the email lands in the tenant's dashboard outbox only (it holds manage links, so it is never shown on a public page), and the page says so.
- F22 Plan limits: adding a sixth staff member on Studio shows the upgrade prompt; deposit fields are disabled on Starter.
- F23 Refunds: cancelling inside policy with a paid deposit sets `deposit_status = refund_due` with the cancellation, then asks Razorpay for a full refund and sets `refunded` when it is accepted. Each request carries an idempotency key made from the booking ID, so a retry can't refund twice. If the request fails, or `refund.failed` arrives later, the booking goes back to `refund_due`, the owner sees it, and the hourly `expire-holds` job tries again. Cancelling never waits on the refund. The client is told "5 to 7 working days". Outside policy, the owner can choose refund or keep (`forfeited`).
- F24 Conflict warning: saving time off that overlaps bookings lists them and asks to confirm; bookings are not canceled automatically.
- F25 Audit log: every status change, reschedule, payment and email is written to `booking_events` with actor and time, shown on booking detail.

## 8. Key flows

```mermaid
sequenceDiagram
  participant C as Client
  participant W as Booking page
  participant S as Server
  participant DB as Postgres
  participant RP as Razorpay
  C->>W: Pick service, staff, time
  W->>S: GET availability
  S->>DB: hours, breaks, time off, busy blocks
  S-->>W: slots
  C->>W: Enter details, submit
  S->>DB: BEGIN, expire holds, recheck, INSERT (pending_payment)
  alt deposit
    S->>RP: Create Order
    S-->>C: Pay page opens Razorpay Checkout
    C->>RP: Pay with test card
    RP-->>S: webhook order.paid
    S->>DB: confirm, store payment
  else no deposit
    S->>DB: INSERT confirmed
  end
  S-->>C: Confirmation + email with ICS
```

Other flows to build and test end to end:
1. Reschedule from the manage link inside policy.
2. Try to cancel outside policy: blocked, phone shown.
3. Owner creates a booking from the calendar; marks another as no-show.
4. Owner upgrades from Studio to Practice through Checkout; webhook updates the plan; the billing page shows it, then a cancel at the end of the month.
5. Staff signs in and sees only their own column by default.
6. Client books, then opens "See the confirmation email" and downloads the ICS; reschedules and sees the "Changed" email with SEQUENCE 1.
7. The scheduled `reminders` job, called with the secret, writes the reminder for a booking due tomorrow; called without it, returns 401.

## 9. Content requirements

- All copy in each tenant's voice from DEMO_DATA.md; platform copy in Slatehour's voice (plain, practical, a little dry).
- Booking page: business intro, address with a "Get directions" link, hours table, service list with prices and durations, cancellation policy, parking or access note.
- Slatehour home: what it does, how availability and double-booking protection work (short technical explainer), rate card, "Demo: no real payments".
- Error messages written for people: what happened and what to do next.
- Legal pages: short "Demo terms" and "Privacy in this demo" pages stating no real data is kept.
- No testimonials, ratings or customer counts.

## 10. Targets

| Metric | Target |
| --- | --- |
| Lighthouse mobile on booking pages and home | Performance 90+, Accessibility 95+, Best Practices 95+, SEO 95+ |
| Booking page LCP (mobile, Slow 4G profile) | under 2.5 s |
| Availability API p95 (warm, 30 days, 5 staff) | under 300 ms |
| JS on booking pages | under 120 KB gzipped (163 KB accepted, see PERFORMANCE.md) |
| Line coverage, `lib/availability` and `lib/booking` | 95% / 90% |
| E2E flows passing in CI | all 7 in section 8 plus the main booking flow |
| Time from landing to confirmed booking in the demo | under 60 s for a first-time visitor |
| Monthly running cost | nothing (no domain, no paid plan, no paid service) |

## 11. Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Vercel Hobby cron runs at most once a day | Reminders not 24 h before | No Vercel cron at all; GitHub Actions hourly schedule with a window-based query (F11) |
| GitHub schedules start late or are skipped under load | Reminder a little late | Window-based query catches up next run; `job_runs` shows the gap |
| GitHub disables scheduled workflows after 60 days without repo activity | Reminders and reset stop silently | Outbox footer shows last run time; README notes how to re-enable; any commit restarts the clock |
| Neon free tier cold starts (scale to zero) | First request slow | Show skeletons; cache tenant settings; accept for demo |
| RLS misconfigured (app connects as owner) | Isolation silently off | Separate app role; test that fails if RLS is bypassed |
| Webhook arrives before or after the browser's success callback | Confusing confirmation page | Polling state; webhook is the source of truth |
| Razorpay turns a webhook off after 24 hours of failed deliveries | Payments stop confirming | Quick 200 responses; README notes where to turn it back on |
| Client pays just after the hold expires | Paid, but no slot | Confirm if still free, otherwise refund in full (F9.7) |
| Public demo abused (spam bookings) | Messy demo | Rate limit booking creation per IP (10/hour); nightly reset |
| Visitors type real emails | Real people get emails | Nothing is ever sent to a recipient: emails go to the outbox, plus an optional copy to the developer's own inbox only (F10.6) |
| Resend free daily limit (about 100) | Owner copies stop | Copies are optional and capped at 50 a day; the outbox never depends on Resend |
| Health data entered in Stonecrop notes | Privacy concern | Hint text, no intake forms, nightly wipe |
| Paid domain needed for subdomains and real email | Not on free plans | Path-based tenants and the demo outbox; both upgrade with one domain later |

## 12. Free first

- No domain. Tenants live at `/b/{slug}` on the free `*.vercel.app` address; subdomains are Later.
- Scheduled jobs run from a GitHub Actions hourly workflow; no Vercel cron.
- Emails are shown in the demo outbox; Resend sends only optional copies to the developer's own inbox.
- Payments use Razorpay in test mode, behind one small provider interface.
- Deposits go to the platform's own Razorpay test account; payouts to each tenant are Later (F27), described in the README as the next step.

## 13. Decisions

1. Sign-in is Better Auth rather than Auth.js, whose next version was still in beta.
2. American spelling in everything customers see and in stored values ("color", "canceled"). Razorpay's own names, such as `subscription.cancelled`, stay as they are.
3. Phone numbers use the reserved fictional `555-01XX` range.
4. Deposits are USD orders, paid in the demo with Razorpay's Indian test Visa, 4100 2800 0000 1007. International test cards may be refused, depending on the account's settings.
5. Refunds settle in test mode, so the whole deposit flow can be tried.
6. Billing currency. The rate card keeps USD list prices, because the audience is in the US. The test plans are in INR, because a Razorpay test account may refuse USD plans. Currency and amounts come from config, so an account with USD plans needs no code change. The billing page says plainly, beside the button, that the demo's test checkout bills in rupees and why, and shows the actual INR amount; it never pretends it is USD.
7. The `domutils` advisories (via `@react-email/render > html-to-text > htmlparser2`) are fixed with a pnpm override scoped to `htmlparser2>domutils` (4.1.2). Rendered emails are byte-identical before and after.
