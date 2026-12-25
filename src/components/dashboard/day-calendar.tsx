// The day calendar from "HH:mm" wall-clock times, for /styleguide and fixtures: it converts to
// minutes and draws with CalendarGrid, the same grid the dashboard uses.
import { formatClock, toMinutes } from "@/lib/clock";
import type { BookingStatus } from "@/components/ui/badge";
import type { CalView } from "@/lib/dashboard/calendar";
import { STAFF_COLOR_COUNT } from "@/lib/dashboard/staff-colors";
import { CalendarGrid } from "./calendar-grid";

export type CalendarBooking = {
  id: string;
  start: string;
  end: string;
  client: string;
  service: string;
  status: BookingStatus;
  bufferBeforeMin?: number;
  bufferAfterMin?: number;
};

export type StaffColumn = {
  id: string;
  name: string;
  working: Array<{ start: string; end: string }>;
  breaks?: Array<{ start: string; end: string; label: string }>;
  timeOff?: Array<{ start: string; end: string; label: string }>;
  bookings: CalendarBooking[];
};

const range = (r: { start: string; end: string }) => ({
  startMin: toMinutes(r.start),
  endMin: toMinutes(r.end),
});

/** Fixture columns ("HH:mm") as the grid's view. */
export function viewFromColumns(input: {
  dayLabel: string;
  startHour: number;
  endHour: number;
  columns: StaffColumn[];
  now?: string;
}): CalView {
  const { dayLabel, startHour, endHour, columns, now } = input;
  return {
    kind: "day",
    startMin: startHour * 60,
    endMin: endHour * 60,
    nowMin: now ? toMinutes(now) : null,
    nowLabel: now ? formatClock(now) : null,
    legend: [],
    columns: columns.map((c, i) => ({
      id: c.id,
      name: c.name,
      date: "",
      isToday: Boolean(now),
      staffId: c.id,
      staffColor: i % STAFF_COLOR_COUNT,
      working: c.working.map(range),
      breaks: (c.breaks ?? []).map((b) => ({ ...range(b), label: b.label })),
      timeOff: (c.timeOff ?? []).map((t) => ({ ...range(t), label: t.label })),
      count: c.bookings.length,
      bookings: c.bookings.map((b) => ({
        id: b.id,
        staffId: c.id,
        staffName: c.name,
        staffColor: i % STAFF_COLOR_COUNT,
        ...range(b),
        bufferBeforeMin: b.bufferBeforeMin ?? 0,
        bufferAfterMin: b.bufferAfterMin ?? 0,
        startLabel: formatClock(b.start),
        endLabel: formatClock(b.end),
        dayLabel,
        startIso: "",
        status: b.status,
        deposit: "none",
        depositLabel: null,
        price: "",
        service: b.service,
        client: b.client,
        email: "",
        phone: null,
        lane: 0,
        lanes: 1,
      })),
    })),
  };
}

export function DayCalendar({
  dayLabel,
  startHour,
  endHour,
  columns,
  now,
  selectedId,
}: {
  dayLabel: string;
  startHour: number;
  endHour: number;
  columns: StaffColumn[];
  /** Current wall-clock time in the tenant's zone, "HH:mm". */
  now?: string;
  selectedId?: string;
}) {
  const view = viewFromColumns({ dayLabel, startHour, endHour, columns, now });
  return <CalendarGrid view={view} label={dayLabel} selectedId={selectedId} />;
}
