// One day of the business's book (PRD F13.1 to F13.3): staff columns with working hours, breaks,
// time off and bookings, positioned by wall-clock minutes in the tenant's zone. loadDay reads
// inside withTenant; buildDay is pure (`now` is a parameter), so it is unit-tested on its own,
// DST days included.

import { and, asc, eq, gt, inArray, lt } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookings, breaks, clients, services, staff, timeOff, workingHours } from "@/lib/db/schema";
import type { BookingStatus, DepositStatus } from "@/lib/db/values";
import {
  addDays,
  isoWeekday,
  localDateOf,
  localMinutesOf,
  startOfLocalDay,
  timeToMinutes,
  type LocalDate,
} from "@/lib/dates";

/** Statuses drawn on the calendar; canceled and expired bookings are in the list view only. */
export const CALENDAR_STATUSES = ["pending_payment", "confirmed", "completed", "no_show"] as const;

export type DayBooking = {
  id: string;
  staffId: string;
  startAt: Date;
  endAt: Date;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  status: BookingStatus;
  depositStatus: DepositStatus;
  depositCents: number;
  priceCents: number;
  serviceName: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string | null;
};

export type DayStaff = { id: string; name: string; active: boolean };

export type DayInput = {
  date: LocalDate;
  zone: string;
  now: Date;
  staff: DayStaff[];
  hours: { staffId: string; start: string; end: string }[];
  breaks: { staffId: string; start: string; end: string; label: string }[];
  timeOff: { staffId: string; startsAt: Date; endsAt: Date; reason: string | null }[];
  bookings: DayBooking[];
};

export type Span = { startMin: number; endMin: number };

export type DayColumn = {
  id: string;
  name: string;
  working: Span[];
  breaks: (Span & { label: string })[];
  timeOff: (Span & { label: string })[];
  bookings: (DayBooking & Span)[];
};

export type Day = {
  date: LocalDate;
  /** First and last minute shown, on whole hours. */
  startMin: number;
  endMin: number;
  /** Minutes since local midnight, or null when `now` isn't on this day. */
  nowMin: number | null;
  columns: DayColumn[];
  summary: { count: number; pending: number; firstStart: Date | null };
};

const DEFAULT_START = 9 * 60;
const DEFAULT_END = 17 * 60;
const DAY = 24 * 60;

/** Minutes since local midnight of `date`, clamped to the day (0 to 1440). */
function minutesIn(instant: Date, dayStart: Date, dayEnd: Date, zone: string): number {
  if (instant.getTime() <= dayStart.getTime()) return 0;
  if (instant.getTime() >= dayEnd.getTime()) return DAY;
  return localMinutesOf(instant, zone);
}

const hhmm = (t: string) => timeToMinutes(t.slice(0, 5));

export function buildDay(input: DayInput): Day {
  const dayStart = startOfLocalDay(input.date, input.zone);
  const dayEnd = startOfLocalDay(addDays(input.date, 1), input.zone);
  const span = (a: Date, b: Date): Span => ({
    startMin: minutesIn(a, dayStart, dayEnd, input.zone),
    endMin: minutesIn(b, dayStart, dayEnd, input.zone),
  });

  const booked = new Set(input.bookings.map((b) => b.staffId));
  const people = input.staff.filter((s) => s.active || booked.has(s.id));
  const columns: DayColumn[] = people.map((s) => ({
    id: s.id,
    name: s.name,
    working: input.hours
      .filter((h) => h.staffId === s.id)
      .map((h) => ({ startMin: hhmm(h.start), endMin: hhmm(h.end) }))
      .sort((a, b) => a.startMin - b.startMin),
    breaks: input.breaks
      .filter((b) => b.staffId === s.id)
      .map((b) => ({ startMin: hhmm(b.start), endMin: hhmm(b.end), label: b.label || "Break" })),
    timeOff: input.timeOff
      .filter((t) => t.staffId === s.id)
      .map((t) => ({ ...span(t.startsAt, t.endsAt), label: t.reason || "Time off" })),
    bookings: input.bookings
      .filter((b) => b.staffId === s.id)
      .map((b) => ({ ...b, ...span(b.startAt, b.endAt) }))
      .sort((a, b) => a.startMin - b.startMin),
  }));

  // From the earliest start to the latest end of the day's hours (F13.1), widened to show every
  // booking and its buffers, on whole hours. A day with no hours shows 9 to 5.
  const edges: number[] = [];
  for (const c of columns) {
    for (const w of c.working) edges.push(w.startMin, w.endMin);
    for (const b of c.bookings)
      edges.push(b.startMin - b.bufferBeforeMin, b.endMin + b.bufferAfterMin);
  }
  const lo = edges.length ? Math.min(...edges) : DEFAULT_START;
  const hi = edges.length ? Math.max(...edges) : DEFAULT_END;
  const startMin = Math.max(0, Math.floor(lo / 60) * 60);
  const endMin = Math.min(DAY, Math.max(startMin + 60, Math.ceil(hi / 60) * 60));

  const onDay = input.now.getTime() >= dayStart.getTime() && input.now.getTime() < dayEnd.getTime();
  const all = input.bookings;
  const first = all.reduce<Date | null>(
    (m, b) => (m === null || b.startAt.getTime() < m.getTime() ? b.startAt : m),
    null,
  );
  return {
    date: input.date,
    startMin,
    endMin,
    nowMin: onDay ? localMinutesOf(input.now, input.zone) : null,
    columns,
    summary: {
      count: all.length,
      pending: all.filter((b) => b.status === "pending_payment").length,
      firstStart: first,
    },
  };
}

/** Time off covering every working range of the day. */
export function wholeDayOff(c: DayColumn): boolean {
  if (c.timeOff.length === 0) return false;
  return c.working.every((w) =>
    c.timeOff.some((t) => t.startMin <= w.startMin && t.endMin >= w.endMin),
  );
}

/** Whether anything happens that day: someone works, or a booking stands. */
export function isOpenDay(day: Day): boolean {
  return day.columns.some(
    (c) => c.bookings.length > 0 || (c.working.length > 0 && !wholeDayOff(c)),
  );
}

/**
 * The day's data for buildDay, inside withTenant. `staffId` narrows it to one person (staff see
 * their own column). Bookings and time off are anything overlapping the day.
 */
export async function loadDay(
  tx: Tx,
  input: { date: LocalDate; zone: string; now: Date; staffId?: string | null },
): Promise<DayInput> {
  const dayStart = startOfLocalDay(input.date, input.zone);
  const dayEnd = startOfLocalDay(addDays(input.date, 1), input.zone);
  const weekday = isoWeekday(input.date);
  const own = input.staffId ?? null;

  const people = await tx
    .select({ id: staff.id, name: staff.displayName, active: staff.active })
    .from(staff)
    .where(own ? eq(staff.id, own) : undefined)
    .orderBy(asc(staff.sortOrder), asc(staff.displayName));

  const hours = await tx
    .select({
      staffId: workingHours.staffId,
      start: workingHours.startLocal,
      end: workingHours.endLocal,
    })
    .from(workingHours)
    .where(and(eq(workingHours.weekday, weekday), own ? eq(workingHours.staffId, own) : undefined));

  const pauses = await tx
    .select({
      staffId: breaks.staffId,
      start: breaks.startLocal,
      end: breaks.endLocal,
      label: breaks.label,
    })
    .from(breaks)
    .where(and(eq(breaks.weekday, weekday), own ? eq(breaks.staffId, own) : undefined));

  const away = await tx
    .select({
      staffId: timeOff.staffId,
      startsAt: timeOff.startsAt,
      endsAt: timeOff.endsAt,
      reason: timeOff.reason,
    })
    .from(timeOff)
    .where(
      and(
        lt(timeOff.startsAt, dayEnd),
        gt(timeOff.endsAt, dayStart),
        own ? eq(timeOff.staffId, own) : undefined,
      ),
    );

  const rows = await tx
    .select({
      id: bookings.id,
      staffId: bookings.staffId,
      startAt: bookings.startAt,
      endAt: bookings.endAt,
      bufferBeforeMin: bookings.bufferBeforeMin,
      bufferAfterMin: bookings.bufferAfterMin,
      status: bookings.status,
      depositStatus: bookings.depositStatus,
      depositCents: bookings.depositCents,
      priceCents: bookings.priceCents,
      serviceName: services.name,
      firstName: clients.firstName,
      lastName: clients.lastName,
      clientEmail: clients.email,
      clientPhone: clients.phone,
    })
    .from(bookings)
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .innerJoin(clients, eq(clients.id, bookings.clientId))
    .where(
      and(
        lt(bookings.startAt, dayEnd),
        gt(bookings.endAt, dayStart),
        inArray(bookings.status, [...CALENDAR_STATUSES]),
        own ? eq(bookings.staffId, own) : undefined,
      ),
    )
    .orderBy(asc(bookings.startAt));

  return {
    date: input.date,
    zone: input.zone,
    now: input.now,
    staff: people,
    hours,
    breaks: pauses,
    timeOff: away,
    bookings: rows.map((r) => ({
      id: r.id,
      staffId: r.staffId,
      startAt: r.startAt,
      endAt: r.endAt,
      bufferBeforeMin: r.bufferBeforeMin,
      bufferAfterMin: r.bufferAfterMin,
      status: r.status as BookingStatus,
      depositStatus: r.depositStatus as DepositStatus,
      depositCents: r.depositCents,
      priceCents: r.priceCents,
      serviceName: r.serviceName,
      clientName: `${r.firstName} ${r.lastName}`,
      clientEmail: r.clientEmail,
      clientPhone: r.clientPhone,
    })),
  };
}

/** The ?day=YYYY-MM-DD parameter if it is a real date, otherwise today in the zone. */
export function dayParam(value: string | undefined, zone: string, now: Date): LocalDate {
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    try {
      startOfLocalDay(value, zone); // throws for a date that doesn't exist, like 2026-02-30
      return value;
    } catch {
      // fall through to today
    }
  }
  return localDateOf(now, zone);
}
