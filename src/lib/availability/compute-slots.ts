// The availability engine (PRD F5). Pure: no database, no clock (`now` is an input), no zone but
// the tenant's. Callers pass the staff who are eligible for the service (active, and doing it),
// with their week, breaks, time off and active bookings.
//
// A start time is offered when (F5.2 to F5.4):
// - it is on the local wall-clock grid: midnight plus a multiple of the step (:00, :15, …);
// - the whole block [start - buffer before, start + duration + buffer after) sits inside working
//   time, clear of breaks, time off and other bookings' blocks;
// - it is no earlier than now + minimum notice and no later than now + horizon days.
// Starts come from wall-clock minutes, so a skipped hour offers nothing and a repeated hour offers
// each wall time once, at its first occurrence (F5.5, F5.6). Times in a working range or break
// that don't exist are read as the instant the clocks jump. A working range that ends inside a
// repeated hour ends at the first occurrence (shorter, so never more than the owner meant); a
// break there runs to the second occurrence (longer, for the same reason).
//
// A block may cross midnight into days outside from..to (round-the-clock hours, buffers, notice
// dropping earlier days), so working time and breaks are built for enough days either side to
// hold the longest block, while starts come only from from..to. A start's answer never depends on
// the range asked for: single-day queries joined together equal one query over the whole range.
//
// "Anyone available" (F5.7): one slot per start time, given to the staff member with the fewest
// bookings that local day, then the lowest sort order, then the lowest ID.

import { DateTime } from "luxon";
import { type DayClock, dayClock, MINUTES_PER_DAY, wallMinutes } from "./day-clock";
import { containing, type Interval, subtract } from "./intervals";

export type WeeklyRange = {
  /** ISO weekday, Monday = 1. */
  weekday: number;
  /** Local wall-clock times, "HH:mm" or Postgres "HH:mm:ss"; end may be "24:00:00". */
  start: string;
  end: string;
};

export type TimeRange = { start: Date; end: Date };

export type StaffBooking = {
  /** The appointment's start: decides which day it counts towards. */
  start: Date;
  /** The blocked time, buffers included. */
  blockStart: Date;
  blockEnd: Date;
};

export type StaffAvailability = {
  id: string;
  name: string;
  sortOrder: number;
  workingHours: readonly WeeklyRange[];
  breaks: readonly WeeklyRange[];
  timeOff: readonly TimeRange[];
  /** Active bookings only (confirmed, and pending payment with a hold that hasn't expired). */
  bookings: readonly StaffBooking[];
};

export type SlotQuery = {
  /** The tenant's IANA zone: days, weekdays and the slot grid are on its wall clock. */
  timezone: string;
  service: { durationMin: number; bufferBeforeMin: number; bufferAfterMin: number };
  staff: readonly StaffAvailability[];
  now: Date;
  /** First and last local day, inclusive, YYYY-MM-DD. */
  from: string;
  to: string;
  stepMin: number;
  minNoticeMin: number;
  horizonDays: number;
};

export type Slot = { start: Date; end: Date; staffId: string; staffName: string };

const MINUTE = 60_000;

function check(ok: boolean, message: string): void {
  if (!ok) throw new RangeError(message);
}

const wholeAtLeast = (n: number, min: number) => Number.isInteger(n) && n >= min;

function validate(q: SlotQuery): void {
  const s = q.service;
  check(wholeAtLeast(s.durationMin, 1), "durationMin must be a whole number above 0");
  check(
    wholeAtLeast(s.bufferBeforeMin, 0) && wholeAtLeast(s.bufferAfterMin, 0),
    "buffers must be whole numbers, 0 or more",
  );
  check(
    wholeAtLeast(q.stepMin, 1) && MINUTES_PER_DAY % q.stepMin === 0,
    "stepMin must divide a day evenly",
  );
  check(
    wholeAtLeast(q.minNoticeMin, 0) && wholeAtLeast(q.horizonDays, 0),
    "minNoticeMin and horizonDays must be whole numbers, 0 or more",
  );
  check(!Number.isNaN(q.now.getTime()), "now must be a valid date");
  check(q.from <= q.to, "from must not be after to");
}

const addDays = (date: string, n: number) =>
  DateTime.fromISO(date, { zone: "UTC" }).plus({ days: n }).toISODate()!;

/** Local days from..to, inclusive. */
function days(from: string, to: string, zone: string): DayClock[] {
  const out: DayClock[] = [];
  let d = DateTime.fromISO(from, { zone: "UTC" });
  for (let date = from; date <= to; date = (d = d.plus({ days: 1 })).toISODate()!) {
    out.push(dayClock(date, zone));
  }
  return out;
}

/**
 * Whole local days either side of from..to that a block can reach into. Days are at least 23
 * hours long, plus one spare. Callers loading bookings and time off cover at least these days.
 */
export function blockReachDays(service: SlotQuery["service"]): number {
  const reach = Math.max(service.bufferBeforeMin, service.durationMin + service.bufferAfterMin);
  return Math.ceil(reach / (23 * 60)) + 1;
}

/** The wall-clock grid of a day: each start time once, at its first occurrence. */
function grid(day: DayClock, step: number): number[] {
  const out: number[] = [];
  for (let m = 0; m < MINUTES_PER_DAY; m += step) {
    const t = day.at(m, "earliest");
    if (t !== null) out.push(t);
  }
  return out;
}

function weekly(
  ranges: readonly WeeklyRange[],
  clocks: readonly DayClock[],
  kind: "work" | "break",
): Interval[] {
  const out: Interval[] = [];
  for (const day of clocks) {
    for (const r of ranges) {
      if (r.weekday !== day.weekday) continue;
      // Seconds round inwards for working time and outwards for breaks.
      const start = wallMinutes(r.start);
      const end = wallMinutes(r.end);
      out.push(
        kind === "work"
          ? {
              start: day.atOrNext(Math.ceil(start), "earliest"),
              end: day.atOrNext(Math.floor(end), "earliest"),
            }
          : {
              start: day.atOrNext(Math.floor(start), "earliest"),
              end: day.atOrNext(Math.ceil(end), "latest"),
            },
      );
    }
  }
  return out;
}

const toInterval = (start: Date, end: Date): Interval => ({
  start: start.getTime(),
  end: end.getTime(),
});

/** Index of the day an instant falls on, or -1 outside the range. */
function dayIndex(clocks: readonly DayClock[], t: number): number {
  let lo = 0;
  let hi = clocks.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (t < clocks[mid]!.start) hi = mid - 1;
    else if (t >= clocks[mid]!.end) lo = mid + 1;
    else return mid;
  }
  return -1;
}

type Pickable = { staff: StaffAvailability; bookingsThatDay: number };

const better = (a: Pickable, b: Pickable) =>
  a.bookingsThatDay - b.bookingsThatDay ||
  a.staff.sortOrder - b.staff.sortOrder ||
  (a.staff.id < b.staff.id ? -1 : 1);

export function computeSlots(q: SlotQuery): Slot[] {
  validate(q);
  const { durationMin, bufferBeforeMin, bufferAfterMin } = q.service;
  const earliest = q.now.getTime() + q.minNoticeMin * MINUTE;
  const latest = DateTime.fromJSDate(q.now, { zone: q.timezone })
    .plus({ days: q.horizonDays })
    .toMillis();

  // Only days that can hold an offered start; working time and breaks also cover the days
  // around them that a block can reach into.
  const clocks = days(q.from, q.to, q.timezone).filter(
    (d) => d.end > earliest && d.start <= latest,
  );
  if (clocks.length === 0) return [];
  const pad = blockReachDays(q.service);
  const reachable = days(
    addDays(clocks[0]!.date, -pad),
    addDays(clocks[clocks.length - 1]!.date, pad),
    q.timezone,
  );
  const starts = clocks.map((d) => grid(d, q.stepMin).filter((t) => t >= earliest && t <= latest));

  const best = new Map<number, Pickable>();
  for (const member of q.staff) {
    const busy = [
      ...weekly(member.breaks, reachable, "break"),
      ...member.timeOff.map((r) => toInterval(r.start, r.end)),
      ...member.bookings.map((b) => toInterval(b.blockStart, b.blockEnd)),
    ];
    const free = subtract(weekly(member.workingHours, reachable, "work"), busy);
    if (free.length === 0) continue;

    const perDay = new Array<number>(clocks.length).fill(0);
    for (const b of member.bookings) {
      const i = dayIndex(clocks, b.start.getTime());
      if (i >= 0) perDay[i]!++;
    }

    starts.forEach((dayStarts, i) => {
      for (const t of dayStarts) {
        const blockStart = t - bufferBeforeMin * MINUTE;
        const blockEnd = t + (durationMin + bufferAfterMin) * MINUTE;
        if (containing(free, blockStart, blockEnd) < 0) continue;
        const candidate = { staff: member, bookingsThatDay: perDay[i]! };
        const current = best.get(t);
        if (!current || better(candidate, current) < 0) best.set(t, candidate);
      }
    });
  }

  return [...best.entries()]
    .sort(([a], [b]) => a - b)
    .map(([t, { staff }]) => ({
      start: new Date(t),
      end: new Date(t + durationMin * MINUTE),
      staffId: staff.id,
      staffName: staff.name,
    }));
}
