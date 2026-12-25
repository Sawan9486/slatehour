# DEMO DATA: Slatehour

Everything here is fictional: the businesses, the people and the street addresses.

Phone numbers use the `555-0100` to `555-0199` range, which is reserved for fiction in North America. Emails use `example.com`.

---

## 1. The platform: Slatehour

- What it is: an appointment book for small businesses: booking page, calendar, deposits, reminders.
- Voice: plain, practical, a little dry. Says what it does and how. No promises about growth or revenue.
- Sample lines:
  - "An appointment book for small businesses."
  - "Clients pick a time that is actually free. Two people can't take the same slot: the database won't allow it."
  - "Clients pay the deposit by card when they book. Reminders go out the day before."
- Plans (rate card):

| Plan | Staff | Deposits | Reminders | Price |
| --- | --- | --- | --- | --- |
| Starter | 1 | No | No | $0 |
| Studio | up to 5 | Yes | Yes | $29 / month |
| Practice | up to 15 | Yes | Yes | $79 / month |

---

## 2. Tenant 1: Juniper Row Salon (Austin, Texas)

| Field | Value |
| --- | --- |
| Slug | `juniper-row` |
| Address | 2213 Pennant Street, Austin, TX 78702 |
| Phone | (512) 555-0147 |
| Email | hello@juniper-row.example.com |
| Time zone | America/Chicago |
| Currency | USD |
| Accent | `#B43B28` (brick) |
| Plan | Studio ($29/month), status active |
| Cancellation window | 24 hours |
| Minimum notice | 2 hours |
| Booking horizon | 60 days |

**Story.** Dana opened Juniper Row in 2019 in a 1940s bungalow on the east side, after eleven years behind other people's chairs. Four chairs in what used to be the living room, a treatment room at the back, a juniper tree by the porch that gave the place its name. Known for color that grows out softly and cuts that still work six weeks later. Mostly regulars; most new clients come from a friend's recommendation.

**Voice.** Warm, direct, a little wry. Second person. Short sentences. At most one exclamation mark on a page. No beauty-industry superlatives.
- Intro (on the booking page): "We're a small salon on Pennant Street. Book the service you want and the person you want, or let us pick whoever's free."
- Policy line: "Need to move your appointment? Do it here up to 24 hours before. After that, give us a call."
- Deposit line: "Color services take a deposit when you book. It comes off your bill."
- Parking: "Two spots behind the salon, off the alley. Street parking on Pennant is free after 6."

**Hours**

| Day | Hours |
| --- | --- |
| Monday | Closed |
| Tuesday – Friday | 10:00 AM – 7:00 PM |
| Saturday | 9:00 AM – 5:00 PM |
| Sunday | Closed |

**Staff**

| First name | Role | Services | Weekly hours (local) | Break |
| --- | --- | --- | --- | --- |
| Dana | Owner, senior stylist | Cuts, color, balayage, gloss | Tue–Fri 10:00–17:00, Sat 9:00–15:00 | 13:00–13:45 Tue–Fri |
| Marisol | Color specialist | Color, balayage, gloss, blowout | Tue–Sat 10:00–19:00 (Sat 9:00–17:00) | 13:30–14:15 |
| Teo | Stylist | Men's cut, women's cut, blowout | Wed–Sat 11:00–19:00 (Sat 9:00–17:00) | 14:00–14:30 |
| Priya | Stylist, curly hair | Curly cut, women's cut, gloss, blowout | Tue, Thu, Fri, Sat 10:00–18:00 (Sat 9:00–17:00) | 13:00–13:45 |
| Jules | Esthetician | Facial, brows | Tue–Sat 10:00–16:00 | 12:30–13:00 |

**Services** (prices in USD)

| Category | Service | Duration | Buffer after | Price | Deposit | Staff |
| --- | --- | --- | --- | --- | --- | --- |
| Cut and style | Women's cut and style | 60 min | 10 | $85 | — | Dana, Teo, Priya |
| Cut and style | Men's cut | 30 min | 5 | $45 | — | Teo, Dana |
| Cut and style | Curly cut (dry cut, shaped curl by curl) | 75 min | 10 | $110 | — | Priya |
| Cut and style | Blowout | 45 min | 5 | $50 | — | Marisol, Teo, Priya |
| Color | Single-process color | 90 min | 15 | $120 | $30 | Dana, Marisol |
| Color | Gloss and toner | 45 min | 10 | $55 | — | Dana, Marisol, Priya |
| Color | Partial highlights | 120 min | 15 | $165 | $40 | Dana, Marisol |
| Color | Balayage | 180 min | 15 | $245 | $60 | Marisol, Dana |
| Skin and brows | Express facial | 50 min | 10 | $75 | — | Jules |
| Skin and brows | Brow shaping | 20 min | 5 | $28 | — | Jules |

Buffer before is 0 for all services, except balayage (10 min for consultation).

**Policies**
- Reschedule or cancel online up to 24 hours before. Deposits are refunded in full inside that window.
- Inside 24 hours, or a no-show: the deposit is kept. Without a deposit, there's no fee, but the owner can mark a no-show.
- More than 15 minutes late: "We'll do what we can in the time left, or rebook you."

---

## 3. Tenant 2: Stonecrop Physical Therapy (Portland, Oregon)

| Field | Value |
| --- | --- |
| Slug | `stonecrop` |
| Address | 4410 SE Larkspur Avenue, Portland, OR 97206 |
| Phone | (503) 555-0182 |
| Email | frontdesk@stonecrop.example.com |
| Time zone | America/Los_Angeles |
| Currency | USD |
| Accent | `#0F6E6A` (deep teal) |
| Plan | Practice ($79/month), status active |
| Cancellation window | 48 hours |
| Minimum notice | 12 hours |
| Booking horizon | 45 days |

**Story.** Hannah, a doctor of physical therapy, worked nine years in a hospital outpatient department before opening Stonecrop in 2021 in a former print shop on the southeast side. Every visit is one-on-one with the same therapist for the full time. Clients are runners, climbers, people with desk-job backs and necks, and new parents. Self-pay; the clinic gives a superbill on request for clients to send to their insurer.

**Voice.** Calm, plain and specific. "We" voice. Explains what will happen rather than promising results. No medical claims.
- Intro: "One-on-one physical therapy in Southeast Portland. Your first visit is an hour: we'll talk, look at how you move, and agree on a plan."
- Not-sure line: "Not sure which to book? Book an initial evaluation."
- Policy line: "Please give us 48 hours' notice to change or cancel. Inside 48 hours, call the front desk."
- Privacy line on the details form: "Please don't include medical details here. We'll ask in person."
- Access: "Step-free entrance on Larkspur. Bike racks out front. Street parking."

**Hours**

| Day | Hours |
| --- | --- |
| Monday – Thursday | 7:00 AM – 7:00 PM |
| Friday | 7:00 AM – 3:00 PM |
| Saturday | 8:00 AM – 12:00 PM |
| Sunday | Closed |

**Staff**

| First name | Credentials | Focus | Weekly hours (local) | Break |
| --- | --- | --- | --- | --- |
| Hannah | DPT, owner | Spine, return to running | Mon–Thu 8:00–16:00, Sat 8:00–12:00 | 12:00–12:45 Mon–Thu |
| Ben | DPT | Sports injuries, running, climbing | Mon–Thu 11:00–19:00, Fri 7:00–15:00 | 14:30–15:15 |
| Ruth | DPT | Pelvic health, pre- and postnatal | Mon, Tue, Thu 7:00–15:00, Fri 7:00–13:00 | 11:00–11:30 |
| Sam | LMT | Sports massage | Tue–Thu 12:00–19:00, Sat 8:00–12:00 | 15:30–16:00 |

**Services** (self-pay prices, USD)

| # | Visit type | Duration | Buffer after | Price | Deposit | Staff |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Initial evaluation | 60 min | 10 | $165 | $50 | Hannah, Ben, Ruth |
| 2 | Follow-up visit | 45 min | 10 | $120 | — | Hannah, Ben, Ruth |
| 3 | Short follow-up | 30 min | 10 | $85 | — | Hannah, Ben |
| 4 | Running assessment (includes treadmill video) | 60 min | 15 | $175 | $50 | Ben, Hannah |
| 5 | Pelvic health evaluation | 75 min | 15 | $190 | $50 | Ruth |
| 6 | Sports massage, 60 min | 60 min | 10 | $105 | — | Sam |
| 7 | Sports massage, 90 min | 90 min | 10 | $150 | — | Sam |

One-line descriptions (shown under each numbered choice):
1. "First visit for a new problem. History, movement tests and a plan."
2. "For clients already under our care."
3. "A quick check-in and exercise update."
4. "Gait and form review on the treadmill, with a written summary."
5. "First visit with Ruth. Private room, unhurried."
6. "Deep tissue work for training recovery."
7. "Longer session for full-body work."

**Policies**
- 48-hour window; deposits refunded in full inside it; kept for late cancellations and no-shows.
- First visit: arrive 10 minutes early.
- Demo disclaimer in the footer: "Demo clinic. No health information is collected or stored."

---

## 4. Seed data

The seed is deterministic (seeded PRNG, seed `2026`) and relative to the seed date, so the nightly reset keeps the calendar current. `scripts/seed.ts` takes `--today=YYYY-MM-DD` for tests.

### Volumes

| Data | Juniper Row | Stonecrop |
| --- | --- | --- |
| Clients | 420 | 310 |
| Past bookings (last 10 weeks) | about 1,250 | about 780 |
| Future bookings (next 4 weeks) | about 200 | about 150 |
| Time off entries | 4 | 4 (Ben twice, Ruth, Sam: see Time off) |
| Email log entries (demo outbox) | emails for the last 30 bookings and next 10 reminders, about 45 | about 45 |

### Size on the free database

Neon's free plan gives about 0.5 GB. This seed is small:

| Table | Rows after seed (both tenants) | Estimated size with indexes |
| --- | --- | --- |
| clients | about 730 | under 1 MB |
| bookings | about 2,600 | about 2 MB |
| booking_events | about 11,000 | about 3 MB |
| email_log | about 90 (cap 500 per tenant after visitors) | about 2 MB (under 25 MB at the cap; HTML is compressed by Postgres) |
| everything else | under 500 | under 1 MB |
| **Total** | | **about 10–15 MB, under 60 MB at the outbox cap** |

The nightly reset trims visitor bookings and `email_log`, so it doesn't grow. Check with `select pg_size_pretty(pg_database_size(current_database()))` after the first seed.

### Rules for generating bookings
- Walk every working day for every staff member; fill slots by placing services weighted by popularity (Juniper: women's cut 26%, men's cut 18%, single-process color 14%, gloss 10%, blowout 9%, balayage 6%, highlights 6%, curly cut 5%, facial 4%, brows 2%. Stonecrop: follow-up 46%, initial evaluation 16%, short follow-up 14%, sports massage 60 13%, running assessment 5%, pelvic health evaluation 4%, sports massage 90 2%).
- Target fill rate of working time, as used by the seed (`src/lib/seed/data.ts`):
  - Past weeks: Juniper Row 77%, Stonecrop 64%. Here the volumes table wins; these rates produce its past numbers within 5%.
  - Future weeks 1 to 4, both businesses: 65%, 45%, 25%, 10%, so the demo has times to book. Here the rates win and the volumes follow: about 200 future bookings at Juniper Row and about 150 at Stonecrop, within 10% on most seed dates (up to about 230 at Juniper Row after a nightly reset).
- Future days vary around the week's rate: each person's working days in a week get fill factors spread evenly from 0.1 to 1.9 times the rate, in shuffled order (the seed date never gets the quietest). So everyone has one quiet day and one busy day each week, and long services find an open afternoon early. Past days keep the plain rate.
- The first open day after every closed one (Tuesday at Juniper Row, Monday at Stonecrop) is never anyone's quiet day: everyone who works gets at least the week's average rate, traded with another of their days, and at least one booking. On a closed day the dashboard shows that next open day, so a Sunday or Monday visitor sees a busy calendar. Later weeks still thin out, these days with them.
- After every seed, every service has a free time within 7 days (10 for services of 120 minutes or more) and at least 6 times on 2 or more days in the first two weeks (tested with the availability engine on 12 seed dates).
- Saturdays fill 15% above weekdays at Juniper Row; Monday mornings fill 20% above average at Stonecrop.
- Past booking status mix: canceled 9% (two-thirds inside policy), no-show 4% Juniper / 6% Stonecrop, the rest completed (about 87% Juniper, 85% Stonecrop).
- Future: confirmed 97%, canceled 3%. Plus exactly one `pending_payment` hold created at seed time (expires in 30 min) to demo the hold.
- Deposits follow the status: paid for confirmed and completed deposit services; refunded for in-policy cancels; forfeited for late cancels and no-shows.
- Clients: 60% of bookings from returning clients (Juniper) and 80% (Stonecrop, because of follow-ups). Each Stonecrop client with an initial evaluation gets 2–8 follow-ups spaced 7–14 days apart.
- No booking may violate the exclusion constraint: the seed inserts through `lib/booking/create` in a dry-run-free mode that skips emails, so it uses the same rules as the app.

### Client names
Generated from fixed lists of 80 first names and 80 last names reflecting a mixed US population (e.g. Lena Ortiz, Marcus Bell, Hye-jin Park, Aaron Whitfield, Priyanka Rao, Sofia Delgado, Tomás Reyes, Grace Holloway, Malik Johnson, Ingrid Svensson). Email: `{first}.{last}{n}@example.com`, lower-cased, accents stripped. 40% have a phone, drawn from `(512) 555-01XX` and `(503) 555-01XX`.

### Time off
- Juniper Row: Marisol, a full week starting the Tuesday of future week 3 ("Vacation"); Teo, next Saturday afternoon from 13:00; Jules, a past Friday; Dana, a past Wednesday morning.
- Stonecrop: Ben, every other Friday in the future range ("Course"); Ruth, a Monday in future week 2; Sam, a past Saturday.

### Fixture tenant (tests only, not seeded in production)
"Fixture Studio", slug `fixture`, America/Chicago, 2 staff, 2 services: Service A ($60, 45 min, no deposit) and Service B ($100, 60 min, $20 deposit). March 2026 bookings, 20 in total:
- 15 completed: 5 × A, 10 × B. Service revenue $1,300.
- 2 no-shows: 1 × A, 1 × B (deposit forfeited).
- 3 canceled: 1 × B inside policy (deposit refunded), 1 × B late (deposit forfeited), 1 × A late.
- Bookings metric (completed + no-show + confirmed): 17. No-show rate 2 / 17 = 11.8%. Cancellations 3.
- Deposits: 13 paid × $20 = $260, refunded $20, net collected $240.
Stats tests assert these exact numbers.

---

## 5. Test accounts

| Email | Role | Tenant |
| --- | --- | --- |
| owner@example.com | Owner (shown as Dana) | Juniper Row |
| staff@example.com | Staff (Marisol) | Juniper Row |
| clinic-owner@example.com | Owner (Hannah) | Stonecrop |
| clinic-staff@example.com | Staff (Ben) | Stonecrop |
| multi@example.com | Owner of both | Both (tests the tenant switcher) |
| client@example.com | Client (no account) | Used in e2e bookings |

In demo mode the sign-in page offers one-click buttons for the first three. These accounts only exist when `DEMO_MODE=true` or in tests. None of them receives real email: their emails, like every client's, appear in the demo outbox. The only real address the app may deliver to is `OWNER_INBOX` (the developer's own).

Razorpay test cards:
- `4100 2800 0000 1007` (Visa, Indian): the demo's deposit card. Works on USD orders.
- `5555 5555 5555 4444` (Mastercard) and `4012 8888 8888 1881` (Visa): international cards; an account may refuse them. Not used.
- `5104 0155 5555 5558` (Mastercard): subscriptions with an international card; not tested.
Any future expiry, any CVV. The test bank page shows Success and Failure buttons (not a code field): Failure is how to demo a declined payment. Checkout may first ask "Save your card?"; the pay page passes Checkout's documented `remember_customer: false`, which turns off card saving.

In demo mode Checkout is prefilled with `client@example.com` and a fictional phone number, never what the visitor typed (PRD F9.9).
