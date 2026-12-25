// The calendar's data as the browser gets it (PRD F13): plain numbers and strings, with every
// time already written in the tenant's zone, so the client never converts a time itself.
// Pure: buildDay's output in, serialisable views out.

import type { BookingStatus, DepositStatus } from "@/lib/db/values";
import { addDays, isoWeekday, type LocalDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { clockOf, longDateOf, shortDateOf } from "@/lib/public/slot-format";
import type { Day, DayColumn } from "./day";

export type CalBooking = {
  id: string;
  staffId: string;
  staffName: string;
  /** Which of the five staff colours, 0 to 4 (staff-colors.ts). */
  staffColor: number;
  startMin: number;
  endMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  /** "10:00 AM", "11:00 AM" in the tenant's zone. */
  startLabel: string;
  endLabel: string;
  /** "Tuesday, May 12". */
  dayLabel: string;
  startIso: string;
  status: BookingStatus;
  deposit: DepositStatus;
  depositLabel: string | null;
  price: string;
  service: string;
  client: string;
  email: string;
  phone: string | null;
  /** Lane in a shared column (week, all staff) and how many lanes that cluster has. */
  lane: number;
  lanes: number;
};

export type Range = { startMin: number; endMin: number };
export type LabelledRange = Range & { label: string };

export type CalColumn = {
  id: string;
  /** Column heading: a staff name (day) or a short date (week). */
  name: string;
  /** Week view: "Mon", "12". */
  weekday?: string;
  dayOfMonth?: string;
  date: LocalDate;
  isToday: boolean;
  /** Who this column books for when an empty slot is clicked (null: several people). */
  staffId: string | null;
  /** The colour of the person this column is for (day view); null for a day of the week. */
  staffColor: number | null;
  working: Range[];
  breaks: LabelledRange[];
  timeOff: LabelledRange[];
  bookings: CalBooking[];
  count: number;
};

export type CalView = {
  kind: "day" | "week";
  startMin: number;
  endMin: number;
  /** Minutes since midnight now, for the now line, or null when now isn't in view. */
  nowMin: number | null;
  nowLabel: string | null;
  columns: CalColumn[];
  /** Week view: whose colours are on show. */
  legend: { id: string; name: string; color: number }[];
};

function bookingsOf(c: DayColumn, zone: string): CalBooking[] {
  return c.bookings.map((b) => ({
    id: b.id,
    staffId: b.staffId,
    staffName: c.name,
    staffColor: 0,
    startMin: b.startMin,
    endMin: b.endMin,
    bufferBeforeMin: b.bufferBeforeMin,
    bufferAfterMin: b.bufferAfterMin,
    startLabel: clockOf(b.startAt, zone),
    endLabel: clockOf(b.endAt, zone),
    dayLabel: longDateOf(b.startAt, zone),
    startIso: b.startAt.toISOString(),
    status: b.status,
    deposit: b.depositStatus,
    depositLabel: b.depositCents > 0 ? formatCents(b.depositCents) : null,
    price: formatCents(b.priceCents),
    service: b.serviceName,
    client: b.clientName,
    email: b.clientEmail,
    phone: b.clientPhone,
    lane: 0,
    lanes: 1,
  }));
}

/** One column per staff member. */
export function dayView(day: Day, zone: string, now: Date, today: LocalDate): CalView {
  return {
    kind: "day",
    startMin: day.startMin,
    endMin: day.endMin,
    nowMin: day.nowMin,
    nowLabel: day.nowMin === null ? null : clockOf(now, zone),
    legend: [],
    columns: day.columns.map((c) => {
      const list = bookingsOf(c, zone);
      return {
        id: c.id,
        name: c.name,
        date: day.date,
        isToday: day.date === today,
        staffId: c.id,
        staffColor: 0,
        working: c.working,
        breaks: c.breaks,
        timeOff: c.timeOff,
        bookings: list,
        count: list.length,
      };
    }),
  };
}

/**
 * Side by side where bookings overlap in one column (week view, all staff): each booking gets the
 * first free lane, and every booking in a cluster of overlaps shares that cluster's lane count.
 */
export function assignLanes(list: CalBooking[]): CalBooking[] {
  const sorted = [...list].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  const out: CalBooking[] = [];
  let cluster: CalBooking[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const close = () => {
    for (const b of cluster) b.lanes = laneEnds.length;
    cluster = [];
    laneEnds = [];
  };
  for (const original of sorted) {
    const b = { ...original };
    if (b.startMin >= clusterEnd) close();
    let lane = laneEnds.findIndex((end) => end <= b.startMin);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(b.endMin);
    } else {
      laneEnds[lane] = b.endMin;
    }
    b.lane = lane;
    clusterEnd = Math.max(clusterEnd, b.endMin);
    cluster.push(b);
    out.push(b);
  }
  close();
  return out;
}

/**
 * Seven day columns from Monday. With one person chosen the columns show their hours, breaks and
 * time off; with everyone they show when anyone works and the bookings, side by side where they
 * overlap.
 */
export function weekView(
  days: Day[],
  zone: string,
  now: Date,
  today: LocalDate,
  staffId: string | null,
): CalView {
  const startMin = Math.min(...days.map((d) => d.startMin));
  const endMin = Math.max(...days.map((d) => d.endMin));
  const todayDay = days.find((d) => d.nowMin !== null);
  return {
    kind: "week",
    startMin,
    endMin,
    nowMin: todayDay?.nowMin ?? null,
    nowLabel: todayDay ? clockOf(now, zone) : null,
    legend: legendOf(days, staffId),
    columns: days.map((d) => {
      const noon = new Date(`${d.date}T12:00:00Z`);
      const cols = staffId ? d.columns.filter((c) => c.id === staffId) : d.columns;
      const one = staffId ? cols[0] : undefined;
      const list = assignLanes(cols.flatMap((c) => bookingsOf(c, zone)));
      return {
        id: d.date,
        name: shortDateOf(noon, "UTC"),
        weekday: shortDateOf(noon, "UTC").slice(0, 3),
        dayOfMonth: String(Number(d.date.slice(8, 10))),
        date: d.date,
        isToday: d.date === today,
        staffId: staffId,
        staffColor: null,
        working: one ? one.working : union(cols.flatMap((c) => c.working)),
        breaks: one ? one.breaks : [],
        timeOff: one ? one.timeOff : [],
        bookings: list,
        count: list.length,
      };
    }),
  };
}

/** The people in a week: whoever is chosen, else everyone who appears in it, in column order. */
function legendOf(days: Day[], staffId: string | null): CalView["legend"] {
  const seen = new Map<string, string>();
  for (const c of days.flatMap((d) => d.columns)) {
    if (!staffId || c.id === staffId) seen.set(c.id, c.name);
  }
  return [...seen].map(([id, name]) => ({ id, name, color: 0 }));
}

/** The view with each person's colour filled in, from staffColors' map. */
export function withStaffColors(view: CalView, colors: ReadonlyMap<string, number>): CalView {
  const of = (id: string) => colors.get(id) ?? 0;
  return {
    ...view,
    legend: view.legend.map((p) => ({ ...p, color: of(p.id) })),
    columns: view.columns.map((c) => ({
      ...c,
      staffColor: view.kind === "day" && c.staffId ? of(c.staffId) : null,
      bookings: c.bookings.map((b) => ({ ...b, staffColor: of(b.staffId) })),
    })),
  };
}

/** Ranges merged where they touch or overlap: when anyone is working. */
export function union(ranges: Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a.startMin - b.startMin);
  const out: Range[] = [];
  for (const r of sorted) {
    const last = out.at(-1);
    if (last && r.startMin <= last.endMin) last.endMin = Math.max(last.endMin, r.endMin);
    else out.push({ ...r });
  }
  return out;
}

/** The Monday of the week holding `date`. */
export function mondayOf(date: LocalDate): LocalDate {
  return addDays(date, 1 - isoWeekday(date));
}
