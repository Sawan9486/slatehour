// Checks seed rows against the rules in DEMO_DATA.md section 4. Used on the generator's output
// (unit tests, including seed dates next to the clock changes) and on rows read back from the
// database (integration test). Returns a list of problems; empty means the rows follow the rules.

import { localDateOf, localMinutesOf, timeToMinutes } from "@/lib/dates";
import { isoWeekday } from "@/lib/dates";
import type { SeedRows } from "./generate";

/** Statuses whose time was really taken (or is held): these may never overlap. */
const TOOK_TIME = new Set(["completed", "no_show", "confirmed", "pending_payment"]);

type Row = SeedRows["bookings"][number];

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d));
const time = (t: string) => timeToMinutes(t.slice(0, 5));

export function seedProblems(rows: SeedRows, zone: string, now: Date): string[] {
  const problems: string[] = [];
  const add = (b: Row, what: string) =>
    problems.length < 50 && problems.push(`${b.id} (${iso(b.startAt)}): ${what}`);

  const servicesById = new Map(rows.services.map((s) => [s.id!, s]));
  const does = new Set(rows.staffServices.map((l) => `${l.staffId}/${l.serviceId}`));

  for (const b of rows.bookings) {
    const start = b.startAt as Date;
    const blockStart = b.blockStartAt as Date;
    const blockEnd = b.blockEndAt as Date;
    const service = servicesById.get(b.serviceId);
    if (!service) {
      add(b, "unknown service");
      continue;
    }
    if (!does.has(`${b.staffId}/${b.serviceId}`)) add(b, "staff member doesn't do this service");

    // Copied from the service.
    if (b.priceCents !== service.priceCents || b.depositCents !== (service.depositCents ?? 0))
      add(b, "price or deposit differs from the service");

    // Inside working hours, outside breaks: by local wall clock, on the booking's local date.
    const date = localDateOf(blockStart, zone);
    if (localDateOf(blockEnd, zone) !== date && localMinutesOf(blockEnd, zone) !== 0)
      add(b, "block crosses midnight");
    const weekday = isoWeekday(date);
    const from = localMinutesOf(blockStart, zone);
    const to = from + (blockEnd.getTime() - blockStart.getTime()) / 60_000;
    if (localMinutesOf(start, zone) % 15 !== 0) add(b, "start isn't on the 15-minute grid");
    const inHours = rows.workingHours.some(
      (h) =>
        h.staffId === b.staffId &&
        h.weekday === weekday &&
        time(h.startLocal) <= from &&
        to <= time(h.endLocal),
    );
    if (!inHours) add(b, "outside working hours");
    const inBreak = rows.breaks.some(
      (k) =>
        k.staffId === b.staffId &&
        k.weekday === weekday &&
        from < time(k.endLocal) &&
        time(k.startLocal) < to,
    );
    if (inBreak) add(b, "overlaps a break");
    const inTimeOff = rows.timeOff.some(
      (t) =>
        t.staffId === b.staffId &&
        blockStart < (t.endsAt as Date) &&
        (t.startsAt as Date) < blockEnd,
    );
    if (inTimeOff) add(b, "overlaps time off");

    // Deposits follow the status.
    const hasDeposit = (b.depositCents ?? 0) > 0;
    const expected: Record<string, string[]> = hasDeposit
      ? {
          completed: ["paid"],
          confirmed: ["paid"],
          no_show: ["forfeited"],
          canceled: ["refunded", "forfeited"],
          pending_payment: ["pending"],
        }
      : {
          completed: ["none"],
          confirmed: ["none"],
          no_show: ["none"],
          canceled: ["none"],
          pending_payment: [],
        };
    if (!(expected[b.status] ?? []).includes(b.depositStatus))
      add(b, `deposit ${b.depositStatus} doesn't fit ${b.status}`);

    // Past and future statuses.
    const past = blockStart < now;
    if (past && ["confirmed", "pending_payment"].includes(b.status)) add(b, "past but still open");
    if (!past && ["completed", "no_show"].includes(b.status)) add(b, "future but already finished");
    if ((b.createdAt as Date) > now) add(b, "created after the seed's now");
    if (b.status === "canceled") {
      const at = b.canceledAt as Date;
      if (!at || at > now || at < (b.createdAt as Date) || at > start)
        add(b, "canceled at an impossible time");
    }
  }

  // No overlaps, buffers included, among bookings whose time was taken.
  const byStaff = new Map<string, Row[]>();
  for (const b of rows.bookings) {
    if (!TOOK_TIME.has(b.status)) continue;
    const list = byStaff.get(b.staffId) ?? [];
    list.push(b);
    byStaff.set(b.staffId, list);
  }
  for (const list of byStaff.values()) {
    list.sort((x, y) => (x.blockStartAt as Date).getTime() - (y.blockStartAt as Date).getTime());
    for (let i = 1; i < list.length; i += 1) {
      if ((list[i]!.blockStartAt as Date) < (list[i - 1]!.blockEndAt as Date))
        add(list[i]!, `overlaps ${list[i - 1]!.id}`);
    }
  }
  return problems;
}

export type SeedStats = {
  clients: number;
  past: number;
  future: number;
  timeOff: number;
  pastStatus: Record<string, number>;
  futureStatus: Record<string, number>;
  canceledInPolicy: number;
  holds: number;
};

export function seedStats(rows: SeedRows, now: Date, windowHours: number): SeedStats {
  const pastStatus: Record<string, number> = {};
  const futureStatus: Record<string, number> = {};
  let past = 0;
  let canceledInPolicy = 0;
  for (const b of rows.bookings) {
    const isPast = (b.startAt as Date) < now;
    if (isPast) past += 1;
    const map = isPast ? pastStatus : futureStatus;
    map[b.status] = (map[b.status] ?? 0) + 1;
    if (isPast && b.status === "canceled") {
      const notice = ((b.startAt as Date).getTime() - (b.canceledAt as Date).getTime()) / 3600_000;
      if (notice >= windowHours) canceledInPolicy += 1;
    }
  }
  return {
    clients: rows.clients.length,
    past,
    future: rows.bookings.length - past,
    timeOff: rows.timeOff.length,
    pastStatus,
    futureStatus,
    canceledInPolicy,
    holds: rows.bookings.filter((b) => b.status === "pending_payment").length,
  };
}
