// Turns a TenantDef into rows for one seed date. Pure: no database and no clock. The seed's "now"
// is 06:00 on the seed date in the tenant's zone (before either business opens), so the whole
// seed date counts as future. Same date in, same rows out (apart from manage-token hashes, which
// are random on purpose: see tokenHash).
//
// Bookings: every working day of every staff member is walked from opening to close. At each
// 15-minute point the walk either places a service (weighted by popularity among the services
// that person does and that still fit) or leaves the time free, with a probability chosen so the
// share of working time booked matches the fill rate. Blocks (buffers included) never cross a
// break, time off or the end of a shift, and never overlap. Canceled bookings are added on top
// (their time was freed), still inside working hours. Every row is planned by
// lib/booking/create.ts (planBooking), like any other booking.

import type {
  breaks as breaksTable,
  clients as clientsTable,
  memberships as membershipsTable,
  services as servicesTable,
  staff as staffTable,
  staffServices as staffServicesTable,
  tenants as tenantsTable,
  timeOff as timeOffTable,
  workingHours as workingHoursTable,
} from "@/lib/db/schema";
import type { Actor, BookingSource } from "@/lib/db/values";
import {
  planBooking,
  type NewBookingEvent,
  type NewBookingRow,
  type StatusChoice,
} from "@/lib/booking/create";
import {
  addDays,
  addMinutes,
  isoWeekday,
  localToUtc,
  minutesToTime,
  startOfLocalDay,
  timeToMinutes,
  type LocalDate,
} from "@/lib/dates";
import {
  FIRST_NAMES,
  LAST_NAMES,
  type ServiceDef,
  type StaffDef,
  type TenantDef,
  type TimeOffRule,
  type Weekday,
} from "./data";
import { createRng, seedFor, stableUuid, type Rng } from "./random";
import { DEMO_ACCOUNTS } from "@/lib/auth/demo-accounts";

export const PAST_DAYS = 70; // 10 weeks
export const FUTURE_DAYS = 28; // 4 weeks, the seed date included
export const SEED_NOW_LOCAL = "06:00";
/** Future staff-days' fill factors run evenly from the first to the second (see below). */
export const FUTURE_SPREAD = [0.1, 1.9] as const;

export type SeedRows = {
  tenant: typeof tenantsTable.$inferInsert;
  staff: (typeof staffTable.$inferInsert)[];
  services: (typeof servicesTable.$inferInsert)[];
  staffServices: (typeof staffServicesTable.$inferInsert)[];
  workingHours: (typeof workingHoursTable.$inferInsert)[];
  breaks: (typeof breaksTable.$inferInsert)[];
  timeOff: (typeof timeOffTable.$inferInsert)[];
  clients: (typeof clientsTable.$inferInsert)[];
  /** The demo accounts' memberships (DEMO_DATA.md section 5); their users are global rows. */
  memberships: (typeof membershipsTable.$inferInsert)[];
  bookings: NewBookingRow[];
  events: NewBookingEvent[];
};

type Interval = [start: number, end: number]; // local minutes since midnight

type Candidate = {
  date: LocalDate;
  staff: StaffDef;
  service: ServiceDef;
  /** Local minutes of the appointment start. */
  start: number;
  kind: "took-place" | "canceled" | "hold";
  past: boolean;
};

const alignUp = (m: number, step = 15) => Math.ceil(m / step) * step;

function subtract(ranges: Interval[], cut: Interval): Interval[] {
  const out: Interval[] = [];
  for (const [s, e] of ranges) {
    if (cut[1] <= s || cut[0] >= e) {
      out.push([s, e]);
      continue;
    }
    if (cut[0] > s) out.push([s, cut[0]]);
    if (cut[1] < e) out.push([cut[1], e]);
  }
  return out;
}

/** The first date in [from, from + 6] with this ISO weekday. */
function weekdayInWeek(from: LocalDate, weekday: Weekday): LocalDate {
  for (let i = 0; i < 7; i += 1) {
    const d = addDays(from, i);
    if (isoWeekday(d) === weekday) return d;
  }
  throw new Error("unreachable");
}

type ResolvedTimeOff = {
  staffKey: string;
  /** Local dates covered and the local minutes blocked on each. */
  days: { date: LocalDate; block: Interval }[];
  allDay: boolean;
  reason: string | null;
};

function resolveTimeOff(def: TenantDef, today: LocalDate): ResolvedTimeOff[] {
  const out: ResolvedTimeOff[] = [];
  const staffOf = (key: string) => def.staff.find((s) => s.key === key)!;
  const allDay = (staffKey: string, dates: LocalDate[], reason: string | null) =>
    out.push({
      staffKey,
      days: dates.map((date) => ({ date, block: [0, 24 * 60] as Interval })),
      allDay: true,
      reason,
    });
  for (const rule of def.timeOff as TimeOffRule[]) {
    switch (rule.kind) {
      case "future-week-tuesday-week": {
        const tuesday = weekdayInWeek(addDays(today, 7 * (rule.week - 1)), 2);
        allDay(
          rule.staff,
          Array.from({ length: 7 }, (_, i) => addDays(tuesday, i)),
          rule.reason,
        );
        break;
      }
      case "next-saturday-from": {
        const saturday = weekdayInWeek(addDays(today, 1), 6);
        const end = staffOf(rule.staff).hours[6]![1];
        out.push({
          staffKey: rule.staff,
          days: [{ date: saturday, block: [timeToMinutes(rule.from), timeToMinutes(end)] }],
          allDay: false,
          reason: rule.reason,
        });
        break;
      }
      case "past-weekday": {
        const date = weekdayInWeek(addDays(today, -7 * rule.weeksAgo), rule.weekday);
        if (rule.until) {
          const start = staffOf(rule.staff).hours[rule.weekday]![0];
          out.push({
            staffKey: rule.staff,
            days: [{ date, block: [timeToMinutes(start), timeToMinutes(rule.until)] }],
            allDay: false,
            reason: rule.reason,
          });
        } else {
          allDay(rule.staff, [date], rule.reason);
        }
        break;
      }
      case "future-weekday-every-other": {
        const first = weekdayInWeek(today, rule.weekday);
        for (let d = first; d < addDays(today, FUTURE_DAYS); d = addDays(d, 14)) {
          allDay(rule.staff, [d], rule.reason);
        }
        break;
      }
      case "future-week-weekday": {
        allDay(
          rule.staff,
          [weekdayInWeek(addDays(today, 7 * (rule.week - 1)), rule.weekday)],
          rule.reason,
        );
        break;
      }
    }
  }
  return out;
}

/** Free working time for one staff member on one date: hours minus break minus time off. */
function freeSegments(staff: StaffDef, date: LocalDate, timeOff: ResolvedTimeOff[]): Interval[] {
  const weekday = isoWeekday(date) as Weekday;
  const hours = staff.hours[weekday];
  if (!hours) return [];
  let free: Interval[] = [[timeToMinutes(hours[0]), timeToMinutes(hours[1])]];
  if (staff.breakRange && staff.breakDays.includes(weekday)) {
    free = subtract(free, [timeToMinutes(staff.breakRange[0]), timeToMinutes(staff.breakRange[1])]);
  }
  for (const t of timeOff) {
    if (t.staffKey !== staff.key) continue;
    for (const d of t.days) if (d.date === date) free = subtract(free, d.block);
  }
  return free;
}

/** The business is open on this date and was closed the day before (by its weekly hours). */
export function isReopeningDay(def: TenantDef, date: LocalDate): boolean {
  const open = (d: LocalDate) => def.staff.some((s) => s.hours[isoWeekday(d) as Weekday]);
  return open(date) && !open(addDays(date, -1));
}

/**
 * Future weeks: each person's working days that week get fill factors spread evenly over
 * FUTURE_SPREAD, in shuffled order, so the week's rate is the average but every person has one
 * quiet day and one busy day each week. Long services (a 3-hour balayage) then find an open
 * afternoon within the first week instead of only scattered short gaps. Past weeks keep the plain
 * rate, so the history is unchanged (and the random draws here come after it).
 *
 * The first open day after a closed one is never anyone's quiet day: on the closed day the
 * dashboard shows that day's calendar, so a visitor's first look is a busy one.
 */
function futureWeekFactors(
  rng: Rng,
  def: TenantDef,
  weekStart: LocalDate,
  timeOff: ResolvedTimeOff[],
  busyFirst: boolean,
): Map<string, number> {
  // weekStart is a future week's first day; for week 1 that is the seed date.
  const out = new Map<string, number>();
  for (const staff of def.staff) {
    const days: LocalDate[] = [];
    for (let i = 0; i < 7; i += 1) {
      const date = addDays(weekStart, i);
      if (freeSegments(staff, date, timeOff).length > 0) days.push(date);
    }
    const [lo, hi] = FUTURE_SPREAD;
    const factors = days.map((_, i) =>
      days.length === 1 ? 1 : lo + ((hi - lo) * i) / (days.length - 1),
    );
    for (let i = factors.length - 1; i > 0; i -= 1) {
      const j = rng.int(0, i);
      [factors[i], factors[j]] = [factors[j]!, factors[i]!];
    }
    // The seed date itself may be mostly behind the minimum notice, so its quiet day would be
    // wasted: swap it onto another day.
    if (days.length > 1 && days[0] === weekStart && factors[0] === lo) {
      [factors[0], factors[1]] = [factors[1]!, factors[0]!];
    }
    const busy = days.map((date) => (busyFirst && date === weekStart) || isReopeningDay(def, date));
    busy.forEach((mustBeBusy, i) => {
      if (!mustBeBusy || factors[i]! >= 1) return;
      // Traded for the day nearest the average from above, so the week's total is the same.
      const fuller = factors.map((f, j) => [f, j] as const).filter(([f, j]) => f >= 1 && !busy[j]);
      const [, at] = fuller.sort(([a], [b]) => a - b)[0] ?? [0, i];
      [factors[i], factors[at]] = [factors[at]!, factors[i]!];
    });
    days.forEach((date, i) => out.set(`${staff.key} ${date}`, factors[i]!));
  }
  return out;
}

const blockOf = (s: ServiceDef, start: number): Interval => [
  start - s.bufferBeforeMin,
  start + s.durationMin + s.bufferAfterMin,
];

/** A service fits at point t if its aligned start leaves the whole block before segEnd. */
function startAt(s: ServiceDef, t: number): number {
  return alignUp(t + s.bufferBeforeMin);
}

function fillDay(
  rng: Rng,
  def: TenantDef,
  staff: StaffDef,
  services: ServiceDef[],
  date: LocalDate,
  segments: Interval[],
  fill: number,
  past: boolean,
): Candidate[] {
  const placed: Candidate[] = [];
  const weekday = isoWeekday(date);
  const avgBlock =
    services.reduce(
      (sum, s) => sum + s.weight * (s.durationMin + s.bufferBeforeMin + s.bufferAfterMin),
      0,
    ) / services.reduce((sum, s) => sum + s.weight, 0);
  const cap = (f: number) => Math.min(0.97, f);

  for (const [segStart, segEnd] of segments) {
    let t = segStart;
    for (;;) {
      const fitting = services.filter(
        (s) => startAt(s, t) + s.durationMin + s.bufferAfterMin <= segEnd,
      );
      if (fitting.length === 0) break;
      let f = fill;
      if (weekday === 6) f *= 1 + def.fill.saturdayBoost;
      if (weekday === 1 && t < 12 * 60) f *= 1 + def.fill.mondayMorningBoost;
      f = cap(f);
      // Chance to book at this point so that booked / (booked + free) ≈ f on average.
      const p = (15 * f) / (avgBlock * (1 - f) + 15 * f);
      if (!rng.chance(p)) {
        t = alignUp(t) === t ? t + 15 : alignUp(t);
        continue;
      }
      const service = rng.weighted(fitting, (s) => s.weight);
      const start = startAt(service, t);
      placed.push({ date, staff, service, start, kind: "took-place", past });
      t = blockOf(service, start)[1];
    }
  }

  // Canceled bookings on top: their time was freed, so they may sit anywhere in working time.
  const cancelShare = past ? def.past.canceled : def.futureCanceled;
  const perTookPlace = cancelShare / (1 - cancelShare);
  const extra = placed.filter(() => rng.chance(perTookPlace)).length;
  for (let i = 0; i < extra; i += 1) {
    const [segStart, segEnd] = rng.pick(segments);
    const fitting = services.filter(
      (s) => startAt(s, segStart) + s.durationMin + s.bufferAfterMin <= segEnd,
    );
    if (fitting.length === 0) continue;
    const service = rng.weighted(fitting, (s) => s.weight);
    const first = startAt(service, segStart);
    const last = segEnd - service.durationMin - service.bufferAfterMin;
    const start = first + 15 * rng.int(0, Math.floor((last - first) / 15));
    placed.push({ date, staff, service, start, kind: "canceled", past });
  }
  return placed;
}

/** Share of the segments' time taken by bookings, buffers included. */
function bookedShare(placed: Candidate[], segments: Interval[]): number {
  const minutes = (ranges: Interval[]) => ranges.reduce((sum, [s, e]) => sum + e - s, 0);
  const taken = placed.filter((c) => c.kind !== "canceled");
  return minutes(taken.map((c) => blockOf(c.service, c.start))) / minutes(segments);
}

/** Draws a day until it really is as full as asked (chance alone can leave someone's day empty).
 *  Gives up after 40 tries with the fullest one. */
function fillBusyDay(draw: () => Candidate[], segments: Interval[], fill: number): Candidate[] {
  let best = draw();
  for (let i = 1; i < 40 && bookedShare(best, segments) < fill * 0.9; i += 1) {
    const next = draw();
    if (bookedShare(next, segments) > bookedShare(best, segments)) best = next;
  }
  return best;
}

function emailPart(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");
}

export type GenerateOptions = {
  /** Called once per booking. The seed passes unusableTokenHash (random, thrown away). */
  tokenHash: () => Buffer;
  /** The moment the history ends, on `today`. By default 06:00, so a seed is the same all day;
   *  the nightly reset passes the real time, so nothing in the outbox is from the future. */
  now?: Date;
  /** Nobody's quiet day falls on `today`: the nightly reset, so the demo opens on a full day. */
  busyToday?: boolean;
};

export function generateTenantSeed(
  def: TenantDef,
  today: LocalDate,
  options: GenerateOptions,
): SeedRows {
  const zone = def.timezone;
  const rng = createRng(seedFor(def.slug));
  const now = options.now ?? localToUtc(today, SEED_NOW_LOCAL, zone)!;
  const idFor = (kind: string, key: string | number) => stableUuid(`${def.slug}/${kind}/${key}`);
  const tenantId = stableUuid(`${def.slug}/tenant`);
  const setupAt = startOfLocalDay(addDays(today, -PAST_DAYS - 60), zone);
  const toUtc = (date: LocalDate, minutes: number) => {
    const t = localToUtc(date, minutesToTime(minutes), zone);
    if (!t)
      throw new Error(`${def.slug}: ${date} ${minutesToTime(minutes)} doesn't exist in ${zone}`);
    return t;
  };

  const staffId = new Map(def.staff.map((s) => [s.key, idFor("staff", s.key)]));
  const serviceId = new Map(def.services.map((s) => [s.key, idFor("service", s.key)]));
  const servicesOf = (staff: StaffDef) => def.services.filter((s) => s.staff.includes(staff.key));

  const rows: SeedRows = {
    tenant: {
      id: tenantId,
      slug: def.slug,
      name: def.name,
      timezone: zone,
      currency: "USD",
      phone: def.phone,
      email: def.email,
      address: def.address,
      intro: def.intro,
      accentHex: def.accentHex,
      coverUrl: def.coverUrl ?? null,
      cancellationWindowHours: def.cancellationWindowHours,
      minNoticeMinutes: def.minNoticeMinutes,
      horizonDays: def.horizonDays,
      slotStepMinutes: 15,
      plan: def.plan,
      subscriptionStatus: "active",
      isDemo: true,
      createdAt: setupAt,
      updatedAt: setupAt,
    },
    staff: def.staff.map((s, i) => ({
      id: staffId.get(s.key)!,
      tenantId,
      displayName: s.displayName,
      credentials: s.credentials,
      bio: s.bio,
      initials: s.initials,
      active: true,
      sortOrder: i,
      createdAt: setupAt,
    })),
    services: def.services.map((s, i) => ({
      id: serviceId.get(s.key)!,
      tenantId,
      name: s.name,
      description: s.description,
      category: s.category,
      durationMin: s.durationMin,
      priceCents: s.priceCents,
      depositCents: s.depositCents,
      bufferBeforeMin: s.bufferBeforeMin,
      bufferAfterMin: s.bufferAfterMin,
      active: true,
      sortOrder: i,
      createdAt: setupAt,
    })),
    staffServices: def.services.flatMap((s) =>
      s.staff.map((k) => ({
        tenantId,
        staffId: staffId.get(k)!,
        serviceId: serviceId.get(s.key)!,
      })),
    ),
    workingHours: def.staff.flatMap((s) =>
      Object.entries(s.hours).map(([weekday, [start, end]]) => ({
        id: idFor("hours", `${s.key}-${weekday}`),
        tenantId,
        staffId: staffId.get(s.key)!,
        weekday: Number(weekday),
        startLocal: start,
        endLocal: end,
      })),
    ),
    breaks: def.staff.flatMap((s) =>
      s.breakRange
        ? s.breakDays.map((weekday) => ({
            id: idFor("break", `${s.key}-${weekday}`),
            tenantId,
            staffId: staffId.get(s.key)!,
            weekday,
            startLocal: s.breakRange![0],
            endLocal: s.breakRange![1],
            label: "Lunch",
          }))
        : [],
    ),
    timeOff: [],
    clients: [],
    memberships: Object.entries(DEMO_ACCOUNTS)
      .filter(([, a]) => a.tenantSlug === def.slug)
      .map(([key, a]) => ({
        id: idFor("membership", key),
        tenantId,
        userId: a.userId,
        role: a.role,
        staffId: staffId.get(a.staffKey)!,
        createdAt: setupAt,
      })),
    bookings: [],
    events: [],
  };

  // ---- time off
  const timeOff = resolveTimeOff(def, today);
  rows.timeOff = timeOff.map((t, i) => {
    const first = t.days[0]!;
    const last = t.days[t.days.length - 1]!;
    return {
      id: idFor("time-off", i),
      tenantId,
      staffId: staffId.get(t.staffKey)!,
      startsAt: t.allDay ? startOfLocalDay(first.date, zone) : toUtc(first.date, first.block[0]),
      endsAt: t.allDay
        ? startOfLocalDay(addDays(last.date, 1), zone)
        : toUtc(last.date, last.block[1]),
      allDay: t.allDay,
      reason: t.reason,
    };
  });

  // ---- place bookings, day by day
  const candidates: Candidate[] = [];
  let dayFactors = new Map<string, number>();
  for (let d = -PAST_DAYS; d < FUTURE_DAYS; d += 1) {
    const date = addDays(today, d);
    const past = d < 0;
    const fill = past ? def.fill.past : def.fill.future[Math.floor(d / 7)]!;
    if (!past && d % 7 === 0)
      dayFactors = futureWeekFactors(
        rng,
        def,
        date,
        timeOff,
        d === 0 && options.busyToday === true,
      );
    for (const staff of def.staff) {
      const segments = freeSegments(staff, date, timeOff);
      if (segments.length === 0) continue;
      const dayFill = past ? fill : fill * dayFactors.get(`${staff.key} ${date}`)!;
      const draw = () => fillDay(rng, def, staff, servicesOf(staff), date, segments, dayFill, past);
      candidates.push(
        ...(!past && isReopeningDay(def, date) ? fillBusyDay(draw, segments, dayFill) : draw()),
      );
    }
  }

  // ---- the one pending hold (Juniper Row): the first free gap tomorrow for a deposit service.
  if (def.key === "juniper-row") {
    const hold = findHold(def, today, timeOff, candidates);
    if (hold) candidates.push(hold);
  }

  // ---- order by time, then give each booking a client and a history
  const instants = candidates.map((c) => toUtc(c.date, c.start));
  const order = candidates
    .map((_, i) => i)
    .sort((a, b) => instants[a]!.getTime() - instants[b]!.getTime() || a - b);

  const clientIds: string[] = [];
  const seen: number[] = []; // client indexes with an earlier booking
  const firstBookingAt: (Date | undefined)[] = [];
  const lastDate: (LocalDate | undefined)[] = [];
  type Plan = { client: number; remaining: number; dueFrom: LocalDate; dueTo: LocalDate };
  const plans: Plan[] = [];
  let nextNew = 0;

  const newClient = (): number | null => (nextNew < def.clients ? nextNew++ : null);
  const returning = (date: LocalDate): number | null => {
    for (let tries = 0; tries < 6 && seen.length > 0; tries += 1) {
      const c = rng.pick(seen);
      if (lastDate[c] !== date) return c;
    }
    return seen.length > 0 ? rng.pick(seen) : null;
  };

  const windowMs = def.cancellationWindowHours * 3600_000;
  const hour = 3600_000;
  const dayMs = 24 * hour;
  const between = (from: number, to: number) =>
    new Date(from + rng.next() * Math.max(0, to - from));

  order.forEach((ci, n) => {
    const c = candidates[ci]!;
    const start = instants[ci]!;

    // Client
    let client: number | null = null;
    if (def.key === "stonecrop") {
      if (c.service.followUp) {
        const due = plans
          .filter(
            (p) =>
              p.remaining > 0 &&
              p.dueFrom <= c.date &&
              c.date <= p.dueTo &&
              lastDate[p.client] !== c.date,
          )
          .sort((a, b) => (a.dueFrom < b.dueFrom ? -1 : 1))[0];
        if (due) {
          client = due.client;
          due.remaining -= 1;
          due.dueFrom = addDays(c.date, 7);
          due.dueTo = addDays(c.date, 14);
        }
      }
      if (client === null) {
        const wantsNew = c.service.startsPlan ? true : !rng.chance(def.returningShare);
        client = (wantsNew ? newClient() : null) ?? returning(c.date) ?? newClient();
        if (c.service.startsPlan && c.kind === "took-place") {
          plans.push({
            client: client!,
            remaining: rng.int(2, 8),
            dueFrom: addDays(c.date, 7),
            dueTo: addDays(c.date, 14),
          });
        }
      }
    } else {
      const wantsReturning = rng.chance(def.returningShare);
      client = (wantsReturning ? returning(c.date) : null) ?? newClient() ?? returning(c.date);
    }
    if (client === null) throw new Error("no client available");
    if (!seen.includes(client)) seen.push(client);
    lastDate[client] = c.date;
    clientIds[client] ??= idFor("client", client);

    // History: when it was booked, how it ended.
    const source: BookingSource = rng.chance(0.85) ? "public" : "dashboard";
    let createdAt = new Date(start.getTime() - rng.int(1, 30) * dayMs - rng.int(0, 600) * 60_000);
    let status: StatusChoice;
    const hasDeposit = c.service.depositCents > 0;
    const events: NewBookingEvent[] = [];
    const bookingId = idFor("booking", n);
    const end = addMinutes(start, c.service.durationMin);

    if (c.kind === "hold") {
      createdAt = now;
      status = { kind: "hold", holdExpiresAt: addMinutes(now, 30) };
    } else if (c.kind === "took-place") {
      if (c.past) {
        const noShowShare = def.past.noShow / (1 - def.past.canceled);
        const noShow = rng.chance(noShowShare);
        status = noShow
          ? { kind: "fixed", status: "no_show", depositStatus: hasDeposit ? "forfeited" : "none" }
          : { kind: "fixed", status: "completed", depositStatus: hasDeposit ? "paid" : "none" };
        events.push({
          tenantId,
          bookingId,
          type: noShow ? "no_show" : "completed",
          actor: "staff",
          data: {},
          createdAt: noShow ? addMinutes(start, 20) : end,
        });
      } else {
        status = {
          kind: "fixed",
          status: "confirmed",
          depositStatus: hasDeposit ? "paid" : "none",
        };
      }
    } else {
      // Canceled. In the past, two-thirds inside the policy window; in the future, all inside
      // (they were canceled ahead) and before the seed's now.
      const inPolicy = !c.past || rng.chance(def.past.canceledInPolicy);
      const latest = c.past
        ? inPolicy
          ? start.getTime() - windowMs - hour
          : start.getTime() - hour
        : Math.min(now.getTime(), start.getTime() - windowMs) - hour;
      const earliest =
        c.past && !inPolicy ? start.getTime() - windowMs + hour : latest - 10 * dayMs;
      if (createdAt.getTime() >= earliest) {
        createdAt = new Date(earliest - rng.int(1, 6) * dayMs);
      }
      const at = between(Math.max(earliest, createdAt.getTime() + hour), latest);
      const by: Actor = rng.chance(0.85) ? "client" : "owner";
      status = {
        kind: "fixed",
        status: "canceled",
        depositStatus: hasDeposit ? (inPolicy ? "refunded" : "forfeited") : "none",
        canceled: { at, by },
      };
      events.push({
        tenantId,
        bookingId,
        type: "canceled",
        actor: by,
        data: { insidePolicy: inPolicy },
        createdAt: at,
      });
      if (hasDeposit && inPolicy) {
        events.push({
          tenantId,
          bookingId,
          type: "deposit_refunded",
          actor: "system",
          data: {},
          createdAt: addMinutes(at, 1),
        });
      }
    }
    if (createdAt > now) createdAt = new Date(now.getTime() - rng.int(10, 600) * 60_000);

    const note =
      def.noteSamples.length > 0 && source === "public" && rng.chance(0.05)
        ? rng.pick(def.noteSamples)
        : null;
    const plan = planBooking({
      id: bookingId,
      tenantId,
      service: { id: serviceId.get(c.service.key)!, active: true, ...c.service },
      staffId: staffId.get(c.staff.key)!,
      staffServiceIds: new Set(servicesOf(c.staff).map((s) => serviceId.get(s.key)!)),
      clientId: clientIds[client]!,
      start,
      status,
      now,
      source,
      manageTokenHash: options.tokenHash(),
      clientTimezone: source === "public" ? zone : null,
      clientNote: note,
      createdAt,
    });
    if (!plan.ok) throw new Error(`${def.slug}: ${c.service.key} for ${c.staff.key}: ${plan.code}`);
    rows.bookings.push(plan.row);

    const creator: Actor = source === "public" ? "client" : "owner";
    events.unshift({
      tenantId,
      bookingId,
      type: "created",
      actor: creator,
      data: { status: hasDeposit ? "pending_payment" : "confirmed" },
      createdAt,
    });
    if (hasDeposit && c.kind !== "hold") {
      events.splice(1, 0, {
        tenantId,
        bookingId,
        type: "deposit_paid",
        actor: "system",
        data: {},
        createdAt: addMinutes(createdAt, 3),
      });
    }
    rows.events.push(...events);
    const known = firstBookingAt[client];
    if (!known || createdAt < known) firstBookingAt[client] = createdAt;
  });

  rows.events = rows.events.map((e, i) => ({ ...e, id: idFor("event", i) }));

  // ---- clients: the ones with bookings first appeared when they first booked; the rest are
  // older clients from before the seeded weeks.
  for (let i = 0; i < def.clients; i += 1) {
    const first = rng.pick(FIRST_NAMES);
    const last = rng.pick(LAST_NAMES);
    const phone = rng.chance(0.4)
      ? `+1${def.areaCode}55501${String(rng.int(0, 99)).padStart(2, "0")}`
      : null;
    rows.clients.push({
      id: clientIds[i] ?? idFor("client", i),
      tenantId,
      email: `${emailPart(first)}.${emailPart(last)}${i + 1}@example.com`,
      firstName: first,
      lastName: last,
      phone,
      createdAt: firstBookingAt[i] ?? addMinutes(setupAt, i * 37),
    });
  }
  return rows;
}

/** Tomorrow's first gap, for a deposit service, that no active booking of that person touches. */
function findHold(
  def: TenantDef,
  today: LocalDate,
  timeOff: ResolvedTimeOff[],
  candidates: Candidate[],
): Candidate | null {
  const service = def.services.find((s) => s.depositCents > 0)!;
  for (let d = 1; d < FUTURE_DAYS; d += 1) {
    const date = addDays(today, d);
    for (const key of service.staff) {
      const staff = def.staff.find((s) => s.key === key)!;
      const taken = candidates
        .filter((c) => c.date === date && c.staff.key === key && c.kind !== "canceled")
        .map((c) => blockOf(c.service, c.start));
      for (const [segStart, segEnd] of freeSegments(staff, date, timeOff)) {
        for (let t = segStart; ; t += 15) {
          const start = startAt(service, t);
          const [bs, be] = blockOf(service, start);
          if (be > segEnd) break;
          if (bs < segStart) continue;
          if (taken.every(([s, e]) => be <= s || bs >= e)) {
            return { date, staff, service, start, kind: "hold", past: false };
          }
        }
      }
    }
  }
  return null;
}
