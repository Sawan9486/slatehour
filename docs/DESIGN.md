# DESIGN: Slatehour

How Slatehour looks and why: the mood, the tokens, the components and each page.

## 1. Mood in words

Calm, exact, clear. A good front desk: the book is open, the pencil is sharp, nobody is rushed. Editorial rather than "app": a serif that sets the tone, a plain sans that does the work, ruled lines instead of boxes, and colour used the way a stamp or a ribbon marker is used. Generous on the public booking pages; tight and functional in the owner dashboard, like the back office of the same hotel.

The surfaces are a cool white, the ink a deep slate, and the back office has a dark slate side menu. Colour does a job: cobalt for what you can press, coral for now, and one colour per person on the calendar.

Three words: **ruled, clear, unhurried**.

## 2. References (kinds of things, not brands)

- Bound appointment books and desk diaries: quarter-hour ruled rows, a printed time column, a ribbon marker for today.
- Letterpress appointment reminder cards: "Your next appointment is on ___ at ___", a small printed logo, a heavy card stock.
- Hotel front desk objects: room-rate cards in a frame, brass key tags with numbers, registration ledgers with columns.
- Old salon and barbershop price boards: service name, dot leaders, price aligned right.
- Clinic intake clipboards and printed visit summaries for Stonecrop: plain headings, numbered notes, a lot of white space.
- Railway and theatre ticket stubs for time slots: a small torn-edge feel is too cute; take only the idea of a slot as a ticket with one number on it.
- Carbon-copy duplicate books and a front desk's outgoing-post ledger, for the demo outbox: every letter that leaves the desk leaves a copy in the book, logged by time, recipient and subject.

Take the feeling and the typographic habits. Never copy a real company's layout, logo or name.

## 3. Palette

All values are CSS variables in `src/styles/tokens.css`, mapped into the Tailwind theme. No hex values anywhere else. Contrast ratios are against `--paper` unless noted (checked with the WCAG formula).

The palette is a slate blue, chosen over an earlier cream and dark green. Token names say what a colour is for, never what it looks like, so a palette can change without a rename. The surface tokens keep the names `--paper*`: they are the page the ruled lines sit on, not a cream.

### Base (platform, booking pages, dashboard)

| Token | Hex | Use | Contrast |
| --- | --- | --- | --- |
| `--paper` | `#F4F7FB` | Page background, a cool white | — |
| `--paper-raised` | `#FFFFFF` | Panels, inputs, dashboard work surface | — |
| `--paper-sunk` | `#E6ECF4` | Table header rows, selected calendar day, code blocks | — |
| `--rule` | `#D3DCE8` | Hairlines, table rules, calendar quarter-hour lines (decorative only) | 1.29 (decorative only, so no minimum applies) |
| `--border-input` | `#6F7D92` | Input and checkbox borders (UI boundary, needs 3:1) | 3.9 (4.2 on raised) |
| `--ink` | `#152033` | Body text, headings | 15.2 |
| `--ink-muted` | `#4A586D` | Secondary text, labels, helper text | 6.7 |
| `--ink-faint` | `#74819A` | Disabled text, large placeholder numerals only | 3.6 (large text only) |
| `--primary` | `#2450C8` | Main buttons, links, selected, today's bar | 6.4 |
| `--primary-deep` | `#1B3E9E` | Primary hover and pressed | 8.8 |
| `--primary-wash` | `#DDE7FF` | Selected row, selected date background, info badges | ink on it 13.2 |
| `--mark` | `#C93A14` | Coral, used sparingly: "today" ribbon, current-time line, the Slatehour mark, required-field asterisk | 4.8 |
| `--on-dark` | `#FFFFFF` | Text on primary, mark and tenant accents | 6.9 on primary |
| `--chart` | `#5F86E0` | Chart bars | 3.3 (needs 3:1) |

### Semantic

| Token | Hex | Background token | Hex | Use |
| --- | --- | --- | --- | --- |
| `--success` | `#0B7A4B` | `--success-wash` | `#D5F3E3` | Confirmed, paid |
| `--warning` | `#8F5200` | `--warning-wash` | `#FFECC2` | Pending payment, past due, inside policy window |
| `--error` | `#C0212F` | `--error-wash` | `#FDE0E2` | No-show, failed payment, form errors |
| `--info` | `#1D3A5F` | `--info-wash` | `#FFE9B8` | The demo strip. Info badges (Refunded, Changed) use `--info` on `--primary-wash`: on the strip's amber they would read as warnings |

Error and the mark are close in hue. Errors always carry an icon and a text label, and the mark appears on a form only as the required asterisk, so they don't get confused.

### Side menu (dashboard, desktop and the icon-only width)

| Token | Hex | Use |
| --- | --- | --- |
| `--rail` | `#1C2B45` | Background |
| `--rail-ink` | `#C9D4E6` | Text and icons (9.5 on the menu) |
| `--rail-ink-current`, `--rail-current` | `#FFFFFF`, `#2F4468` | The current section (9.8) |
| `--rail-mark` | `#FFB52E` | The current section's 3px edge and the focus ring (8.0 on the menu) |
| `--rail-error` | `#FFB3B8` | A failed sign-out |

`.on-rail` in `tokens.css` turns the surface and text tokens over, so the same components work on the dark menu. The phone's tab bar stays light, with `--primary` for the current tab.

### Staff colours (calendar)

| Person | Edge | Wash | Edge on wash |
| --- | --- | --- | --- |
| 1 | `#2450C8` | `#DFE9FF` | 5.6 |
| 2 | `#E0592A` | `#FFE3D6` | 3.1 |
| 3 | `#0F8A5F` | `#D6F3E6` | 3.7 |
| 4 | `#B07600` | `#FFF0C4` | 3.4 |
| 5 | `#7D4FC9` | `#EADFFB` | 4.3 |

Given out in the order people were added (`lib/dashboard/staff-colors.ts`), counting everyone, so a person has one colour on every screen and login; the sixth starts again. The colour says who. What state a booking is in is always a word or an icon.

### Tenant accents (the only thing that changes per tenant, plus logo and cover)

| Tenant | `--tenant-accent` | `--tenant-wash` | Text on accent | Contrast |
| --- | --- | --- | --- | --- |
| Juniper Row Salon | `#B43B28` (brick) | `#F3E0DD` | `--on-dark` | 5.8 (accent on paper 5.4, on its wash 4.6) |
| Stonecrop Physical Therapy | `#0F6E6A` (deep teal) | `#D9E8E7` | `--on-dark` | 6.1 (accent on paper 5.7) |

On tenant pages the tenant accent replaces `--primary` for the primary button, selected slot and links. Slatehour's own chrome keeps its own colours. Both demo accents are far from Slatehour's blue and from each other. Owners can set any accent that passes 4.5:1 against `--paper` (F17).

## 4. Typography

| Role | Font | Source | Weights | Notes |
| --- | --- | --- | --- | --- |
| Display | **Newsreader** (variable, optical size axis 6–72) | Google Fonts | 400, 500, 600; italic 400 | Headings, tenant names, dates on the strip, confirmation card. Set `font-optical-sizing: auto`. |
| UI and text | **Public Sans** (variable) | Google Fonts | 400, 500, 600, 700 | Body, forms, buttons, tables, dashboard. Tabular figures on all times, prices and counts. |

Load both with `next/font/google`, subsets `latin`, `display: swap`. Public Sans must expose `tnum`, and it does. The Google Fonts files next/font downloads list `tnum` in GSUB (`scripts/check-font-features.mjs`), and in the browser ten tabular 1s, 8s and 0s measure the same width. Public Sans stays.

### Type scale (rem at 16px base)

| Token | Size / line height | Font | Use |
| --- | --- | --- | --- |
| `text-xs` | 12 / 16 | Public Sans 500 | Calendar time column, table meta, badges |
| `text-sm` | 14 / 20 | Public Sans 400 | Dashboard body, helper text, table cells |
| `text-base` | 16 / 24 | Public Sans 400 | Booking page body, form fields |
| `text-md` | 18 / 28 | Public Sans 500 | Service names in the list, slot times |
| `text-lg` | 22 / 28 | Newsreader 500 | Card titles, dashboard page titles |
| `text-xl` | 28 / 34 | Newsreader 500 | Section headings |
| `text-2xl` | 36 / 42 | Newsreader 400 | Tenant name on booking page, confirmation date |
| `text-3xl` | 48 / 54 | Newsreader 400 | Slatehour home headings |
| `text-4xl` | 64 / 68 | Newsreader 400 italic allowed | One statement line on the Slatehour home only |

Rules: body 60–75 characters per line (`max-width: 68ch`). Headings 1.1–1.2 line height. Small caps (`font-variant-caps: all-small-caps`, letter-spacing 0.04em) only for the calendar weekday row and the "Appointment" label on the confirmation card; nowhere else. `font-variant-numeric: tabular-nums` on `.num`, all tables, the slot grid and prices.

## 5. Spacing, radius, shadow

- Spacing scale (4px base): `0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128`. Tailwind spacing is replaced by this scale.
- Booking pages: section gaps 64–96, content column 640px max for flows, 1120px for the tenant home. Dashboard: 8–16 gaps, 12px table cell padding horizontally, 8px vertically.
- Grid: 12 columns, 24px gutters on desktop; 4 columns, 16px gutters on mobile; 16px page margin at 375px.

| Token | Value | Use |
| --- | --- | --- |
| `--radius-0` | 0 | Tables, calendar cells, the confirmation card |
| `--radius-sm` | 2px | Slot tickets, badges, inputs |
| `--radius-md` | 4px | Buttons, panels, dialogs |
| `--radius-lg` | 8px | Cover image frame, popovers. Nothing above 8px. No pills. |

| Token | Value | Use |
| --- | --- | --- |
| `--shadow-1` | `0 1px 0 rgb(21 32 51 / 0.06), 0 1px 3px rgb(21 32 51 / 0.08)` | The confirmation card, the floating action bar on mobile |
| `--shadow-2` | `0 12px 32px rgb(21 32 51 / 0.14)` | Dialogs, popovers, calendar side panel |

Two shadow levels in the whole UI. Everything else uses a 1px `--rule` line.

Focus ring: `outline: 2px solid var(--tenant-accent); outline-offset: 2px` on every interactive element. On the dark side menu it is `--rail-mark`, drawn 2px inside so the menu's edge never clips it.

## 6. Component inventory

| Component | Variants | States |
| --- | --- | --- |
| Button | primary (filled accent), secondary (1px ink border), quiet (text + underline on hover), danger | default, hover, pressed, focus, disabled, loading (spinner replaces icon, label stays) |
| Input, Textarea, Select | default, with prefix (`$`), with suffix (`min`) | default, hover, focus, filled, error (message below, icon), disabled, read-only |
| Checkbox, Radio, Switch | — | unchecked, checked, focus, disabled |
| Service row | with deposit note, without | default, hover, focus, selected, unavailable ("No staff this week") |
| Staff chooser | "Anyone available" + monogram tiles | default, selected, disabled |
| Date strip | 14 days, scrollable | today (coral ribbon), selected, no times, past |
| Slot ticket | time only; time + staff initial when "anyone" | default, hover, focus, selected, just taken (struck through, removed after 2 s) |
| Policy card | appointment-card style | default, inside policy window (warning wash) |
| Confirmation card | appointment card with stub | confirmed, pending payment, canceled (diagonal "Canceled" stamp in `--mark`) |
| Badge (status) | confirmed, pending, completed, no-show, canceled, expired | — |
| Table | dense (dashboard), comfortable (clients) | header, row hover, selected, empty, loading skeleton rows |
| Calendar day column | per staff | working, break (hatched), time off (sunk fill + label), booking block, buffer (fine hatch), now line |
| Booking block | by status colour edge (3px left rule) | default, hover, focus, selected, dragging (Could) |
| Side panel | booking detail | open, closing, loading |
| Dialog | confirm, form | open, submitting, error |
| Toast | success, error | enter, exit; auto-dismiss 5 s; pausable |
| Banner | demo, past due, paused | — |
| Stat figure | number, label, change vs previous | up, down, flat, no data |
| Empty state | per list | with action |
| Skeleton | slot grid, table rows, calendar | shaped like content |
| Tenant header | with cover, without cover | — |
| Rate card (pricing) | 3 plans as rows | current plan, upgrade |
| Outbox row | by kind (Confirmed, Changed, Canceled, Reminder, Manage links, New booking) | default, hover, focus, selected |
| Email header panel | — | sent to outbox only, copy sent to developer's inbox |
| Email frame | HTML, plain text | loading, loaded |
| Attachment card | `appointment.ics` | default, hover, focus (download) |
| ICS summary | REQUEST, CANCEL | — |
| Job line | per scheduled job | ran recently, late (over 2 h, warning), never ran |

Every interactive component has hover, pressed and focus styles. Tap targets at least 44 × 44px on mobile (slot tickets are 48px tall).

## 7. Page-by-page layout notes

Each page is built differently. No two consecutive sections share the same structure.

**Slatehour home (`/`)**
- Left-aligned, not centered. Row 1: a 7-column statement in Newsreader 64 ("An appointment book / for small businesses", on these two lines at every width) with a two-line plain explanation below; 5 columns on the right show a live, scaled-down Juniper Row booking card set on paper with a 1px rule border. No buttons over a background; one primary "Try the salon demo" link and one quiet "Try the clinic demo" link.
- Row 2: full-bleed band in `--paper-sunk` with a real screenshot of the week calendar, margin notes in the left gutter (numbered 1–3, like printed annotations) pointing at buffers, time off and the now line.
- Row 3: "How it avoids double bookings": a two-column ledger, text left, a short SQL snippet of the exclusion constraint right, set in a monospace (system `ui-monospace`).
- Row 4: rate card. Plans as rows of a framed table (plan, staff, deposits, reminders, monthly price aligned right with tabular figures). Not three cards.
- Footer: Slatehour mark in `--mark`, demo notice, GitHub link.

**Juniper Row booking home (`/b/juniper-row`)**
- Full-bleed cover photo (salon interior), 40vh desktop, 28vh mobile, with the wordmark and address set below the photo, not over it. On a phone the crop keeps the mirrors and chairs and leaves out most of the ceiling (`lib/tenancy/covers.ts` holds the alt text and the crop).
- Services as a price board: grouped "Cut and style", "Color", "Skin and brows"; each row is name, duration, dot leaders, price right-aligned. Deposit shown as a small line "Deposit $30 at booking".
- Right column (desktop): hours table, address, parking note. On mobile this moves below the services.
- Breaks the grid once: from 1280px the group heading "Color" hangs into the left margin. Narrower than that the margin has no room, so it lines up with the other headings.

**Stonecrop booking home (`/b/stonecrop`)**
- No cover photo. A split layout: left 5 columns with the clinic name, a short plain paragraph, hours and address; right 7 columns with "What kind of visit?" as large numbered choices (1 Initial evaluation, 2 Follow-up, ...), each with a one-line plain description and "Not sure? Book an initial evaluation."
- Practitioner list as monogram tiles with credentials (DPT, LMT), no photos.
- Same components as Juniper Row, different structure: this is how the "swap the logo" test is passed.

**Time picker (`/b/{slug}/book/{serviceId}`)**
- Top: selected service summary in one ruled line (name, duration, price, change link).
- Staff chooser row, then the date strip (dates in Newsreader, weekdays in small caps), then slots grouped Morning / Afternoon / Evening in a 4-column ticket grid (3 on mobile).
- Time zone line under the strip: "Times in Central Time (Austin)" with the toggle (F20). The toggle depends on the visitor's browser, so its place is kept from the start: nothing on the page moves when it appears. For the same reason a time that was just taken stays in its place, struck through.
- Mobile: sticky bottom bar with the chosen time and "Continue".
- A person, day or time tapped before the scripts have loaded gets an accent outline at once and is chosen as soon as the page runs.

**Details (`/b/{slug}/details`)**
- Single 560px column. Form on the left on desktop; the policy card on the right set like the back of an appointment card. Deposit summary at the bottom with "Demo: no real payments".

**Pay the deposit (`/b/{slug}/pay/{id}`)**
- The appointment card again, marked "Pending payment", with the deposit amount set large in tabular figures and one line under it: "We're holding this time until 10:42 AM." No countdown clock. One primary button, "Pay $60 deposit", the Razorpay note, and the demo card line. The Razorpay window opens over this page.
- After paying: the same card with "Confirming your payment…" in place of the button. If the hold ran out and the slot has gone: the refund sentence and up to 3 slot tickets.

**Confirmation (`/b/{slug}/confirmed/{id}`)**
- The appointment card is the page: a white card with `--shadow-1`, "Appointment" in small caps, the date in Newsreader 36, time, staff, service, address. A stub on the right (desktop) or bottom (mobile) separated by a dashed rule, holding "Add to calendar" and "Manage booking".

**Manage (`/b/{slug}/m/{token}`)**
- Same card, plus a ruled action area. Outside the policy window the actions are replaced with the policy sentence and the phone number set large.

**Dashboard (`/dashboard/*`)**
- Denser. Dark slate left rail 224px (collapses to icons at 1024px, bottom tabs on mobile): Today, Calendar, Bookings, Clients, Services, Staff, Hours, Stats, Billing, Settings, then Outbox below a rule (in demo mode it carries a small count of today's emails). On mobile, Outbox sits in the "More" tab.
- Today: a 3-line summary at the top ("14 bookings, 2 pending payment, first at 9:00") in plain text, then the day calendar. No KPI card row.
- Calendar: time column in `text-xs` tabular figures, quarter-hour rules in `--rule`, hour rules in `--border-input`. Booking blocks in their person's wash with a 3px edge in the same colour, and a matching swatch by the name in the column header (a row of names and swatches above the week). Pending, completed, no-show and canceled show an icon in the corner, with the word where there is room; confirmed is the plain case. The selected booking gets a 2px ink frame and `--shadow-2`. Now line in `--mark` with a small time label.
- Bookings and Clients: dense tables, sticky header in `--paper-sunk`, filters in one row above.
- Stats: four stat figures in one ruled row (number in Newsreader 36 tabular, change below), then a bar chart and two tables. Charts drawn with plain SVG (no chart library needed): bars in `--chart`, today in `--primary`.
- Billing: the same rate card as the home page, with "Current plan" marked and a change button on the other rows. Under it, a ruled section with status, next charge date and a quiet "Cancel plan" link, then a dense invoice table (date, amount, status, link). Past due: the warning banner with "Pay with another card".

**Demo outbox, dashboard (`/dashboard/outbox`)**
- The carbon-copy book. Page title "Outbox" in Newsreader 28 (`text-xl`), with one plain line under it: "Every email Slatehour would have sent. There's no domain on this demo, so nothing leaves the app."
- Two panes on desktop. Left, 360px: the ledger. Day headings in Newsreader 22 (`text-lg`, "Tuesday, May 12") with a 1px `--border-input` rule; under each, ruled rows on `--paper-raised`: time in `text-xs` tabular figures in a fixed 56px column, then the recipient name in Public Sans 500 and the subject on a second line in `--ink-muted`, cut with an ellipsis. Kind is a status badge at the row's right edge, reusing the booking badge colours (Confirmed success, Changed info, Canceled error, Reminder warning, others neutral). A paperclip icon (Lucide, 16px) marks rows with an ICS. Selected row: `--primary-wash` with a 3px `--primary` left rule.
- Filters in one row above the ledger: kind as a segmented control with 2px radius (not pills), and a search input. No folders, stars, avatars or coloured initials.
- Right pane, the email as it arrives. A header panel set like the address block of a letter: a two-column definition list (From, To, Date, Subject, Attachment) in `text-sm`, labels in `--ink-muted`, separated by `--rule` lines. Under it a full-width strip in `--info-wash` with an info icon: "Not sent: demo outbox only. With a domain this would go to lena.ortiz4@example.com." (or "Copy sent to the developer's inbox").
- The email itself sits on a `--paper-sunk` desk: the 600px email in a sandboxed iframe, centred, with `--shadow-1` as the only lift on the page, so it reads as one sheet of paper on the desk. A quiet "HTML / Plain text" switch above it, right-aligned.
- Attachment card under the email: a 2px-radius ticket like the slot tickets, 1px `--rule` border: calendar icon, "appointment.ics", size in tabular figures, and a secondary "Download" button. Beside it, "What's inside" as a small ruled table: Method, UID (in `ui-monospace`), Sequence, Starts, Ends, Location. On a Changed email the Sequence cell shows "1 (was 0)" so the update logic is visible.
- Footer of the left pane, in `text-xs` `--ink-muted`: one job line per scheduled job, "Reminders ran 14 min ago · 3 sent". More than 12 hours without a run (26 for the nightly reset) shows in `--warning` with "Schedule may be paused" and a link to the README section.
- Tablet: ledger 300px. Mobile: the ledger is the page; tapping a row opens the email full screen with a "Back to outbox" link at the top; the email frame scales to the screen width.
- Empty: a ruled, blank carbon-copy page drawn with CSS lines (same treatment as the 404), "No emails yet. Book an appointment and the confirmation will appear here." with a link to the tenant's booking page.
- Loading: skeleton ledger rows and a grey sheet where the email goes.

**Booking emails, client view (`/b/{slug}/m/{token}/emails`)**
- Tenant-branded, single 640px column under the tenant header. Heading "Emails for this booking" in Newsreader 28 and the same demo strip. A short ruled list (usually one to three emails), then the selected email on the desk with its attachment card, stacked. Tenant accent replaces `--primary` for the selected row rule and buttons.
- Reached from a quiet link on the confirmation card stub, "See the confirmation email", and from the manage page.

**Sign-in (`/signin`)**: narrow column, email field (only when magic links are configured), and in demo mode three ruled "Sign in as" rows.

**404**: "This page isn't in the book." in Newsreader 36, a ruled empty diary page drawn with CSS lines, links to home and the two demos.

**Emails**: 600px, `--paper` background, tenant logo top-left, appointment card block, plain text version always included. They are designed to be read inside the outbox's desk frame as well as in a mail app, so they carry their own background and never rely on the mail app's.

## 8. Imagery plan

| Where | Search on Unsplash / Pexels | Notes |
| --- | --- | --- |
| Juniper Row cover | Chosen: "striped reception desk, wash basins, oval mirrors" by Tile Merchant Ireland, https://unsplash.com/photos/g2u8gq5XcwE (Unsplash License), cropped, with the real salon's stickers and laptop logo made plain | `public/images/juniper-row-cover.jpg`. Nobody in it. The intro says "a small salon", not "an old house", to match |
| Juniper Row service groups (optional, small) | "scissors comb flat lay", "hair color bowl brush" | Crop square, 160px |
| Slatehour home texture (optional) | "white paper texture", "letterpress card" | Very subtle, or skip |
| Stonecrop | none on the booking page; Open Graph image uses "treatment table natural light" or "resistance bands wooden floor" | Calm, no people |
| 404 | none | CSS-drawn ruled page |

Rules: no photos of people presented as staff (use monogram tiles); no AI-generated people; every photo credited in the README with photographer and link. Compress to AVIF/WebP with `next/image`; cover image under 180 KB at 1440px.

Logos: simple wordmarks made in the display font plus one small mark (a juniper sprig line drawing for Juniper Row; a stacked-stone mark for Stonecrop; a quarter-hour tick mark for Slatehour), drawn as SVG in the palette.

## 9. Icons

Lucide only, stroke width 1.5, 16px in the dashboard and 20px on booking pages (12px only for the status on a calendar block), `currentColor`. Used for: calendar, clock, map pin, phone, chevrons, check, x, alert-triangle, info, credit-card, user, users, user-x, settings, log-out, mail (outbox nav), paperclip, download. No icon above a heading as decoration.

## 10. Motion

- Slot select: background and border change, 150ms ease-out.
- Side panel and dialog: 200ms ease-out slide/fade; closing 150ms.
- "Just taken" slot: strike-through then fade out over 250ms.
- Loading spinner (button loading state): one slow linear turn, about 900ms per turn. Under reduced motion it stays still.
- Toast: fades in over 200ms, fades out over 150ms. Under reduced motion it appears and leaves at once.
- Stats number change when the period changes: no count-up animation; the new number simply replaces the old.
- `prefers-reduced-motion: reduce` turns all transitions to instant.
- No scroll-triggered reveals, no parallax on the cover image.

## 11. Accessibility

- Contrast as in section 3; tenant accents validated on save (F17).
- Date strip is a `radiogroup` with arrow-key navigation; slot grid is a `radiogroup` per part of day; each slot's accessible name includes the full date and zone ("Tuesday, May 12, 10:30 AM Central Time").
- Calendar: every booking block is a button with an accessible name ("10:00 to 11:00, Lena Ortiz, Women's cut and style, confirmed"); a list view toggle offers the same data as a table.
- Forms: visible labels, errors linked with `aria-describedby`, error summary at the top on submit.
- Status never by colour alone: badges carry text; calendar blocks show an icon or the word for every status but confirmed, and all of them in the accessible name. Staff colours always sit beside the name.
- Focus order follows the visual order; the mobile sticky bar does not trap focus.
- Language `en-US`; times use `Intl.DateTimeFormat` with the zone name.

## 12. What to avoid

| Risk | How it would show up | How to avoid it |
| --- | --- | --- |
| Generic SaaS landing page | Centered hero, two buttons, three feature cards for Slatehour | Left-aligned statement, live booking card, annotated calendar, ledger explainer, rate-card table (section 7) |
| Default shadcn look | Zinc greys, rounded-lg cards, default calendar popover | Restyle every primitive to tokens; custom date strip and calendar; radius max 8px |
| Spa cliché for the salon | Blush pink, gold script fonts, marble photos, pill buttons | Brick accent on cool white, Newsreader, price board layout, 4px buttons |
| Clinic cliché for the PT | Teal-and-white medical template, stock photos of smiling therapists | One deep teal on cool white with ruled lines and numbered visit types, no stock photos |
| Same page, different colour | Both tenants use the same layout with swapped accent | Juniper Row: cover photo + price board. Stonecrop: split layout + numbered visit types. Run the swap-the-logo test. |
| KPI card row with sparklines | Four rounded cards with gradient mini charts on the dashboard | One ruled row of numbers; plain bar chart; no gradients |
| Wall of identical slot buttons | 40 pill buttons in one grid | Grouped by part of day, ticket style, 2px radius, staff initial only when needed |
| Fake social proof | "Trusted by 2,000 salons", star ratings | None. Real policies and real hours instead. |
| Emoji in emails | Scissors or calendar emoji in subject lines | Plain subjects: "Your appointment at Juniper Row, Tue, May 12, 10:30 AM" |
| Over-animated booking flow | Steps sliding in, confetti on confirmation | Static steps; the confirmation card simply appears |
| All-caps labels everywhere | "SERVICES", "STAFF", "TIME" | Sentence-case headings; small caps only in the two places listed |
| Razorpay Checkout mismatch | Razorpay's default blue window over the booking page | Pass the tenant's name, logo and accent as Checkout's `name`, `image` and `theme.color`; say "A Razorpay window will open for the payment" beside the button |
| Outbox as a webmail clone | Inbox layout with avatars, stars, coloured initials circles, pill labels, an unread-bold list | Ledger rows with times and badges, letter-style header panel, the email as a sheet on a desk; no mail-client furniture |
| Hiding the demo limit | An outbox that pretends emails were delivered | The plain "Not sent: demo outbox only" strip on every email, and the reason (no domain) in one sentence |

## 13. /styleguide page contents

In this order, each section with a heading and a short note on usage:

1. Palette: every token in section 3, the side menu and staff colours included, as a swatch with name, hex and contrast against paper; tenant accents with their wash and on-accent text.
2. Typography: both families with weights; the full type scale with token names; a tabular-figures demo (a price column and a time column) next to proportional figures.
3. Spacing scale as bars; radius tokens on squares; the two shadows on cards.
4. Buttons: every variant × state, including loading.
5. Form controls: inputs (default, focus, filled, error, disabled), prefix and suffix inputs, select, checkbox, radio, switch, textarea with counter.
6. Booking components: service row, staff chooser, date strip, slot grid (with a "just taken" demo), policy card, confirmation card in all three states. Shown twice, side by side, in Juniper Row brick and Stonecrop teal.
7. Dashboard components: status badges, dense table with empty and loading states, calendar day column with a booking, break, time off, buffer and now line, side panel, stat figures (up, down, flat, no data).
8. Feedback: toasts, banners (demo, past due, paused), dialog, empty states, skeletons, the 404 block.
9. Icons: the Lucide set used, at 16 and 20px.
10. Focus: a row of components with focus forced on, to check the ring.
11. Outbox: ledger rows in every kind and state, email header panel with both delivery strips, attachment card, ICS summary for REQUEST and CANCEL, job lines (recent, late, never ran).

The page is `noindex`, linked from the footer in demo mode.
