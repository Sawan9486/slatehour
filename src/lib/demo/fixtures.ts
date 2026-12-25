// Static content for /styleguide mock-ups, taken from docs/DEMO_DATA.md.
// One consistent fictional day: "now" is Tuesday 12 May 2026, 11:20 AM in Austin (9:20 AM in
// Portland). Nothing here reads the clock, so screenshots repeat. tests/unit/demo-fixtures.test.ts
// checks every sample against the DEMO_DATA rules (who does what, hours, breaks, buffers,
// durations, no overlaps). The app itself uses real data; lint keeps it out of
// everything but /styleguide and tests.

import { formatClock, fromMinutes, toMinutes } from "@/lib/clock";
import type { BookingStatus, DepositStatus } from "@/components/ui/badge";

export const DEMO_TODAY = "2026-05-12";

export type TenantKey = "juniper-row" | "stonecrop";

export type DemoTenant = {
  key: TenantKey;
  name: string;
  scopeClass: string;
  zoneLabel: string;
  zoneCity: string;
  address: string;
  phone: string;
  windowHours: number;
  policyLine: string;
  /** Wall-clock "now" in the tenant's zone, same instant for both tenants. */
  now: { date: string; time: string };
};

export const tenants: Record<TenantKey, DemoTenant> = {
  "juniper-row": {
    key: "juniper-row",
    name: "Juniper Row Salon",
    scopeClass: "tenant-juniper-row",
    zoneLabel: "Central Time",
    zoneCity: "Austin",
    address: "2213 Pennant Street, Austin, TX 78702",
    phone: "(512) 555-0147",
    windowHours: 24,
    policyLine:
      "Need to move your appointment? Do it here up to 24 hours before. After that, give us a call.",
    now: { date: DEMO_TODAY, time: "11:20" },
  },
  stonecrop: {
    key: "stonecrop",
    name: "Stonecrop Physical Therapy",
    scopeClass: "tenant-stonecrop",
    zoneLabel: "Pacific Time",
    zoneCity: "Portland",
    address: "4410 SE Larkspur Avenue, Portland, OR 97206",
    phone: "(503) 555-0182",
    windowHours: 48,
    policyLine:
      "Please give us 48 hours' notice to change or cancel. Inside 48 hours, call the front desk.",
    now: { date: DEMO_TODAY, time: "09:20" },
  },
};

// ---------------------------------------------------------------------------------------------
// Services and staff: the full DEMO_DATA tables, so the rules can be checked.

export type DemoService = {
  id: string;
  name: string;
  description?: string;
  durationMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  priceCents: number;
  depositCents: number;
};

function svc(
  id: string,
  name: string,
  durationMin: number,
  bufferAfterMin: number,
  price: number,
  deposit: number,
  extra: { description?: string; bufferBeforeMin?: number } = {},
): DemoService {
  return {
    id,
    name,
    durationMin,
    bufferBeforeMin: extra.bufferBeforeMin ?? 0,
    bufferAfterMin,
    priceCents: price * 100,
    depositCents: deposit * 100,
    ...(extra.description ? { description: extra.description } : {}),
  };
}

export const services: Record<TenantKey, DemoService[]> = {
  "juniper-row": [
    svc("jr-womens-cut", "Women's cut and style", 60, 10, 85, 0),
    svc("jr-mens-cut", "Men's cut", 30, 5, 45, 0),
    svc("jr-curly-cut", "Curly cut", 75, 10, 110, 0),
    svc("jr-blowout", "Blowout", 45, 5, 50, 0),
    svc("jr-single-color", "Single-process color", 90, 15, 120, 30),
    svc("jr-gloss", "Gloss and toner", 45, 10, 55, 0),
    svc("jr-highlights", "Partial highlights", 120, 15, 165, 40),
    svc("jr-balayage", "Balayage", 180, 15, 245, 60, { bufferBeforeMin: 10 }),
    svc("jr-facial", "Express facial", 50, 10, 75, 0),
    svc("jr-brows", "Brow shaping", 20, 5, 28, 0),
  ],
  stonecrop: [
    svc("sc-initial", "Initial evaluation", 60, 10, 165, 50, {
      description: "First visit for a new problem. History, movement tests and a plan.",
    }),
    svc("sc-follow-up", "Follow-up visit", 45, 10, 120, 0, {
      description: "For clients already under our care.",
    }),
    svc("sc-short", "Short follow-up", 30, 10, 85, 0, {
      description: "A quick check-in and exercise update.",
    }),
    svc("sc-running", "Running assessment", 60, 15, 175, 50, {
      description: "Gait and form review on the treadmill, with a written summary.",
    }),
    svc("sc-pelvic", "Pelvic health evaluation", 75, 15, 190, 50, {
      description: "First visit with Ruth. Private room, unhurried.",
    }),
    svc("sc-massage-60", "Sports massage, 60 min", 60, 10, 105, 0, {
      description: "Deep tissue work for training recovery.",
    }),
    svc("sc-massage-90", "Sports massage, 90 min", 90, 10, 150, 0, {
      description: "Longer session for full-body work.",
    }),
  ],
};

export function serviceById(tenant: TenantKey, id: string): DemoService {
  const found = services[tenant].find((s) => s.id === id);
  if (!found) throw new Error(`Unknown service ${id} at ${tenant}`);
  return found;
}

export type Span = { start: string; end: string };
/** ISO weekday (Monday = 1) -> span. */
type Weekly = Partial<Record<number, Span>>;

function days(list: number[], span: Span): Weekly {
  return Object.fromEntries(list.map((d) => [d, span]));
}

export type DemoStaff = {
  id: string;
  name: string;
  initial: string;
  credentials?: string;
  note: string;
  serviceIds: string[];
  hours: Weekly;
  breaks: Weekly;
};

export const staff: Record<TenantKey, DemoStaff[]> = {
  "juniper-row": [
    {
      id: "dana",
      name: "Dana",
      initial: "D",
      note: "Senior stylist",
      serviceIds: [
        "jr-womens-cut",
        "jr-mens-cut",
        "jr-single-color",
        "jr-gloss",
        "jr-highlights",
        "jr-balayage",
      ],
      hours: {
        ...days([2, 3, 4, 5], { start: "10:00", end: "17:00" }),
        6: { start: "09:00", end: "15:00" },
      },
      breaks: days([2, 3, 4, 5], { start: "13:00", end: "13:45" }),
    },
    {
      id: "marisol",
      name: "Marisol",
      initial: "M",
      note: "Color specialist",
      serviceIds: ["jr-blowout", "jr-single-color", "jr-gloss", "jr-highlights", "jr-balayage"],
      hours: {
        ...days([2, 3, 4, 5], { start: "10:00", end: "19:00" }),
        6: { start: "09:00", end: "17:00" },
      },
      breaks: days([2, 3, 4, 5, 6], { start: "13:30", end: "14:15" }),
    },
    {
      id: "teo",
      name: "Teo",
      initial: "T",
      note: "Stylist",
      serviceIds: ["jr-mens-cut", "jr-womens-cut", "jr-blowout"],
      hours: {
        ...days([3, 4, 5], { start: "11:00", end: "19:00" }),
        6: { start: "09:00", end: "17:00" },
      },
      breaks: days([3, 4, 5, 6], { start: "14:00", end: "14:30" }),
    },
    {
      id: "priya",
      name: "Priya",
      initial: "P",
      note: "Curly hair",
      serviceIds: ["jr-curly-cut", "jr-womens-cut", "jr-gloss", "jr-blowout"],
      hours: {
        ...days([2, 4, 5], { start: "10:00", end: "18:00" }),
        6: { start: "09:00", end: "17:00" },
      },
      breaks: days([2, 4, 5, 6], { start: "13:00", end: "13:45" }),
    },
    {
      id: "jules",
      name: "Jules",
      initial: "J",
      note: "Esthetician",
      serviceIds: ["jr-facial", "jr-brows"],
      hours: days([2, 3, 4, 5, 6], { start: "10:00", end: "16:00" }),
      breaks: days([2, 3, 4, 5, 6], { start: "12:30", end: "13:00" }),
    },
  ],
  stonecrop: [
    {
      id: "hannah",
      name: "Hannah",
      initial: "H",
      credentials: "DPT",
      note: "Spine, return to running",
      serviceIds: ["sc-initial", "sc-follow-up", "sc-short", "sc-running"],
      hours: {
        ...days([1, 2, 3, 4], { start: "08:00", end: "16:00" }),
        6: { start: "08:00", end: "12:00" },
      },
      breaks: days([1, 2, 3, 4], { start: "12:00", end: "12:45" }),
    },
    {
      id: "ben",
      name: "Ben",
      initial: "B",
      credentials: "DPT",
      note: "Sports injuries",
      serviceIds: ["sc-initial", "sc-follow-up", "sc-short", "sc-running"],
      hours: {
        ...days([1, 2, 3, 4], { start: "11:00", end: "19:00" }),
        5: { start: "07:00", end: "15:00" },
      },
      breaks: days([1, 2, 3, 4, 5], { start: "14:30", end: "15:15" }),
    },
    {
      id: "ruth",
      name: "Ruth",
      initial: "R",
      credentials: "DPT",
      note: "Pelvic health",
      serviceIds: ["sc-initial", "sc-follow-up", "sc-pelvic"],
      hours: {
        ...days([1, 2, 4], { start: "07:00", end: "15:00" }),
        5: { start: "07:00", end: "13:00" },
      },
      breaks: days([1, 2, 4, 5], { start: "11:00", end: "11:30" }),
    },
    {
      id: "sam",
      name: "Sam",
      initial: "S",
      credentials: "LMT",
      note: "Sports massage",
      serviceIds: ["sc-massage-60", "sc-massage-90"],
      hours: {
        ...days([2, 3, 4], { start: "12:00", end: "19:00" }),
        6: { start: "08:00", end: "12:00" },
      },
      breaks: days([2, 3, 4], { start: "15:30", end: "16:00" }),
    },
  ],
};

export function staffById(tenant: TenantKey, id: string): DemoStaff {
  const found = staff[tenant].find((s) => s.id === id);
  if (!found) throw new Error(`Unknown staff ${id} at ${tenant}`);
  return found;
}

/** "Ben, DPT", or just "Dana". */
export function staffLabel(person: DemoStaff): string {
  return person.credentials ? `${person.name}, ${person.credentials}` : person.name;
}

/** Closed weekdays (ISO, Monday = 1) per tenant, for the date strip. */
export const closedWeekdays: Record<TenantKey, number[]> = {
  "juniper-row": [1, 7],
  stonecrop: [7],
};

// ---------------------------------------------------------------------------------------------
// Bookings around the demo day (Juniper Row). Feeds the bookings table, the day calendar and
// the side panel. Every status and deposit state appears at least once.

export type DemoBooking = {
  id: string;
  tenant: TenantKey;
  date: string;
  start: string;
  serviceId: string;
  staffId: string;
  client: string;
  email: string;
  status: BookingStatus;
  deposit: DepositStatus;
};

const jr = (b: Omit<DemoBooking, "tenant">): DemoBooking => ({ ...b, tenant: "juniper-row" });

export const bookings: DemoBooking[] = [
  // Thursday 14 May: Hye-jin's booking from the time picker (confirmed at 10:42 today), and the
  // one open hold, made at 11:12 today.
  jr({
    id: "b-hyejin",
    date: "2026-05-14",
    start: "10:30",
    serviceId: "jr-single-color",
    staffId: "marisol",
    client: "Hye-jin Park",
    email: "hye-jin.park@example.com",
    status: "confirmed",
    deposit: "paid",
  }),
  jr({
    id: "b-malik",
    date: "2026-05-14",
    start: "14:00",
    serviceId: "jr-highlights",
    staffId: "dana",
    client: "Malik Johnson",
    email: "malik.johnson7@example.com",
    status: "pending_payment",
    deposit: "pending",
  }),
  // Wednesday 13 May.
  jr({
    id: "b-priyanka-balayage",
    date: "2026-05-13",
    start: "14:30",
    serviceId: "jr-balayage",
    staffId: "marisol",
    client: "Priyanka Rao",
    email: "priyanka.rao5@example.com",
    status: "canceled",
    deposit: "refund_due",
  }),
  jr({
    id: "b-tomas",
    date: "2026-05-13",
    start: "11:00",
    serviceId: "jr-mens-cut",
    staffId: "teo",
    client: "Tomás Reyes",
    email: "tomas.reyes2@example.com",
    status: "confirmed",
    deposit: "none",
  }),
  // Tuesday 12 May, today.
  jr({
    id: "b-priyanka-cut",
    date: "2026-05-12",
    start: "15:00",
    serviceId: "jr-womens-cut",
    staffId: "dana",
    client: "Priyanka Rao",
    email: "priyanka.rao5@example.com",
    status: "confirmed",
    deposit: "none",
  }),
  jr({
    id: "b-grace",
    date: "2026-05-12",
    start: "14:15",
    serviceId: "jr-gloss",
    staffId: "marisol",
    client: "Grace Holloway",
    email: "grace.holloway@example.com",
    status: "confirmed",
    deposit: "none",
  }),
  jr({
    id: "b-aaron",
    date: "2026-05-12",
    start: "14:00",
    serviceId: "jr-mens-cut",
    staffId: "dana",
    client: "Aaron Whitfield",
    email: "aaron.whitfield2@example.com",
    status: "confirmed",
    deposit: "none",
  }),
  jr({
    id: "b-marcus",
    date: "2026-05-12",
    start: "11:15",
    serviceId: "jr-mens-cut",
    staffId: "dana",
    client: "Marcus Bell",
    email: "marcus.bell9@example.com",
    status: "confirmed",
    deposit: "none",
  }),
  jr({
    id: "b-ingrid",
    date: "2026-05-12",
    start: "10:15",
    serviceId: "jr-balayage",
    staffId: "marisol",
    client: "Ingrid Svensson",
    email: "ingrid.svensson3@example.com",
    status: "confirmed",
    deposit: "paid",
  }),
  jr({
    id: "b-lena",
    date: "2026-05-12",
    start: "10:00",
    serviceId: "jr-womens-cut",
    staffId: "dana",
    client: "Lena Ortiz",
    email: "lena.ortiz4@example.com",
    status: "completed",
    deposit: "none",
  }),
  // Last week.
  jr({
    id: "b-aaron-highlights",
    date: "2026-05-09",
    start: "09:00",
    serviceId: "jr-highlights",
    staffId: "dana",
    client: "Aaron Whitfield",
    email: "aaron.whitfield2@example.com",
    status: "no_show",
    deposit: "forfeited",
  }),
  jr({
    id: "b-sofia",
    date: "2026-05-08",
    start: "15:00",
    serviceId: "jr-single-color",
    staffId: "dana",
    client: "Sofia Delgado",
    email: "sofia.delgado6@example.com",
    status: "completed",
    deposit: "paid",
  }),
  jr({
    id: "b-grace-balayage",
    date: "2026-05-08",
    start: "10:15",
    serviceId: "jr-balayage",
    staffId: "marisol",
    client: "Grace Holloway",
    email: "grace.holloway@example.com",
    status: "canceled",
    deposit: "refunded",
  }),
  jr({
    id: "b-tomas-color",
    date: "2026-05-07",
    start: "16:45",
    serviceId: "jr-single-color",
    staffId: "marisol",
    client: "Tomás Reyes",
    email: "tomas.reyes2@example.com",
    status: "expired",
    deposit: "none",
  }),
  // Stonecrop: the booking from its time picker, Thursday 14 May.
  {
    id: "sc-flow",
    tenant: "stonecrop",
    date: "2026-05-14",
    start: "08:15",
    serviceId: "sc-initial",
    staffId: "hannah",
    client: "Nadia Brooks",
    email: "nadia.brooks3@example.com",
    status: "confirmed",
    deposit: "paid",
  },
];

/** Statuses that hold time on the calendar. Canceled and expired bookings free it. */
export const HOLDS_TIME: BookingStatus[] = ["confirmed", "pending_payment", "completed", "no_show"];

export function bookingById(id: string): DemoBooking {
  const found = bookings.find((b) => b.id === id);
  if (!found) throw new Error(`Unknown booking ${id}`);
  return found;
}

/** Time a booking occupies, buffers included, in minutes after midnight. */
export function footprint(b: { tenant: TenantKey; start: string; serviceId: string }) {
  const s = serviceById(b.tenant, b.serviceId);
  const start = toMinutes(b.start);
  return {
    from: start - s.bufferBeforeMin,
    start,
    end: start + s.durationMin,
    to: start + s.durationMin + s.bufferAfterMin,
  };
}

export function endTime(b: { tenant: TenantKey; start: string; serviceId: string }): string {
  return fromMinutes(footprint(b).end);
}

export type DemoTimeOff = Span & {
  tenant: TenantKey;
  staffId: string;
  date: string;
  label: string;
};

/** A sample one-off entry for the calendar's time-off state (the seed's list is separate). */
export const timeOff: DemoTimeOff[] = [
  {
    tenant: "juniper-row",
    staffId: "marisol",
    date: DEMO_TODAY,
    start: "16:30",
    end: "18:00",
    label: "Appointment",
  },
];

/** The day calendar: Juniper Row, today, Dana and Marisol. */
export const calendarDay = {
  tenant: "juniper-row" as TenantKey,
  date: DEMO_TODAY,
  staffIds: ["dana", "marisol"],
  startHour: 10,
  endHour: 19,
  selectedId: "b-ingrid",
};

/** The bookings table: newest first. */
export const tableBookingIds = bookings
  .filter((b) => b.tenant === "juniper-row")
  .sort((a, b) => (a.date + a.start < b.date + b.start ? 1 : -1))
  .map((b) => b.id);
export const tableSelectedId = "b-hyejin";

export type DemoClient = {
  name: string;
  email: string;
  phone: string;
  visits: number;
  lastVisit: string;
  noShows: number;
};

export const clients: DemoClient[] = [
  {
    name: "Lena Ortiz",
    email: "lena.ortiz4@example.com",
    phone: "(512) 555-0163",
    visits: 9,
    lastVisit: "2026-05-12",
    noShows: 0,
  },
  {
    name: "Hye-jin Park",
    email: "hye-jin.park@example.com",
    phone: "",
    visits: 3,
    lastVisit: "2026-04-21",
    noShows: 0,
  },
  {
    name: "Aaron Whitfield",
    email: "aaron.whitfield2@example.com",
    phone: "(512) 555-0118",
    visits: 5,
    lastVisit: "2026-04-18",
    noShows: 1,
  },
];

// ---------------------------------------------------------------------------------------------
// Booking flows (the time picker and appointment card), Thursday 14 May.

export type DemoSlot = { time: string; staffId: string };

export type BookingFlow = {
  serviceId: string;
  date: string;
  /** Staff on the chooser: everyone who does the service. */
  chooserStaffIds: string[];
  /** Shown disabled: no open times in the next two weeks, so they own no slots. */
  fullyBookedStaffIds: string[];
  slots: DemoSlot[];
  selected: DemoSlot;
  /** The booking the selected slot becomes (in `bookings`). */
  bookingId: string;
  /** Pending-payment variant of the card: the 30-minute hold from when the slot was picked. */
  holdUntil: string;
  /** Service rows: one of each state. */
  serviceRows: Array<{
    serviceId: string;
    state: "default" | "selected" | "hover" | "unavailable";
  }>;
  /** A booking inside the policy window, for the policy card. */
  insideWindow: { date: string; time: string };
};

const any = (time: string, staffId: string): DemoSlot => ({ time, staffId });

export const flows: Record<TenantKey, BookingFlow> = {
  "juniper-row": {
    serviceId: "jr-single-color",
    date: "2026-05-14",
    chooserStaffIds: ["dana", "marisol"],
    fullyBookedStaffIds: [],
    // Before Hye-jin booked. Dana's afternoon is taken by Malik Johnson's hold.
    slots: [
      any("10:00", "dana"),
      any("10:15", "dana"),
      any("10:30", "marisol"),
      any("11:00", "dana"),
      any("11:15", "dana"),
      any("14:15", "marisol"),
      any("14:30", "marisol"),
      any("15:15", "marisol"),
      any("16:00", "marisol"),
      any("17:00", "marisol"),
      any("17:15", "marisol"),
    ],
    selected: any("10:30", "marisol"),
    bookingId: "b-hyejin",
    holdUntil: "11:05",
    serviceRows: [
      { serviceId: "jr-womens-cut", state: "default" },
      { serviceId: "jr-single-color", state: "selected" },
      { serviceId: "jr-balayage", state: "hover" },
      { serviceId: "jr-facial", state: "default" },
    ],
    insideWindow: { date: "2026-05-13", time: "11:00" },
  },
  stonecrop: {
    serviceId: "sc-initial",
    date: "2026-05-14",
    chooserStaffIds: ["hannah", "ben", "ruth"],
    fullyBookedStaffIds: ["ruth"],
    slots: [
      any("08:15", "hannah"),
      any("09:30", "hannah"),
      any("10:00", "hannah"),
      any("11:00", "ben"),
      any("13:00", "hannah"),
      any("13:15", "ben"),
      any("15:30", "ben"),
      any("17:15", "ben"),
      any("17:45", "ben"),
    ],
    selected: any("08:15", "hannah"),
    bookingId: "sc-flow",
    holdUntil: "09:50",
    serviceRows: [
      { serviceId: "sc-initial", state: "selected" },
      { serviceId: "sc-follow-up", state: "default" },
      { serviceId: "sc-running", state: "hover" },
      { serviceId: "sc-pelvic", state: "unavailable" },
    ],
    insideWindow: { date: "2026-05-14", time: "08:15" },
  },
};

export const NO_OPEN_TIMES = "No open times in the next two weeks";

export type DemoAppointment = {
  serviceName: string;
  staffName: string;
  dateLabel: string;
  timeLabel: string;
  depositCents: number;
  holdUntil: string;
};

/** The appointment card, derived from the flow so the card and the selected slot agree. */
export function appointmentFor(tenant: TenantKey): DemoAppointment {
  const f = flows[tenant];
  const s = serviceById(tenant, f.serviceId);
  return {
    serviceName: s.name,
    staffName: staffLabel(staffById(tenant, f.selected.staffId)),
    dateLabel: dateLabel(f.date, "long"),
    timeLabel: formatClock(f.selected.time),
    depositCents: s.depositCents,
    holdUntil: formatClock(f.holdUntil),
  };
}

/** Minutes from the tenant's "now" until a wall-clock date and time (negative if past). */
export function minutesUntil(tenant: TenantKey, date: string, time: string): number {
  const now = tenants[tenant].now;
  const dayMs = Date.UTC(...ymd(date)) - Date.UTC(...ymd(now.date));
  return dayMs / 60_000 + toMinutes(time) - toMinutes(now.time);
}

/** Whole hours from the tenant's "now" until a wall-clock date and time, rounded down. */
export function hoursUntil(tenant: TenantKey, date: string, time: string): number {
  return Math.floor(minutesUntil(tenant, date, time) / 60);
}

// ---------------------------------------------------------------------------------------------
// Dates. UTC maths on the date only, never the clock.

function ymd(iso: string): [number, number, number] {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return [y, m - 1, d];
}

/** ISO weekday, Monday = 1. */
export function isoWeekday(iso: string): number {
  const js = new Date(Date.UTC(...ymd(iso))).getUTCDay();
  return js === 0 ? 7 : js;
}

/** "Wed, May 13" (short) or "Thursday, May 14" (long). */
export function dateLabel(iso: string, style: "short" | "long" = "short"): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: style,
    month: style === "long" ? "long" : "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(...ymd(iso))));
}

export type DemoDay = {
  iso: string;
  weekday: string;
  weekdayLong: string;
  day: number;
  monthLong: string;
  isoWeekday: number;
};

/** Calendar days from a fixed ISO date. */
export function daysFrom(startIso: string, count: number): DemoDay[] {
  const [y, mo, d] = ymd(startIso);
  const short = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
  const long = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });
  const month = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(Date.UTC(y, mo, d + i));
    const iso = date.toISOString().slice(0, 10);
    return {
      iso,
      weekday: short.format(date),
      weekdayLong: long.format(date),
      day: date.getUTCDate(),
      monthLong: month.format(date),
      isoWeekday: isoWeekday(iso),
    };
  });
}
