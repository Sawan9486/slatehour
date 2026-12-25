// Builders for engine tests. Not shipped: only *.test.ts files import this.
import { localToUtc, localTimeOf } from "@/lib/dates";
import type { Slot, SlotQuery, StaffAvailability, WeeklyRange } from "./compute-slots";

export const CHICAGO = "America/Chicago";
export const LOS_ANGELES = "America/Los_Angeles";

/** The instant of a local wall-clock time; throws if it doesn't exist. */
export function at(date: string, time: string, zone = CHICAGO): Date {
  const t = localToUtc(date, time, zone);
  if (!t) throw new Error(`${date} ${time} doesn't exist in ${zone}`);
  return t;
}

export const everyDay = (start: string, end: string): WeeklyRange[] =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start, end }));

export function staffMember(overrides: Partial<StaffAvailability> = {}): StaffAvailability {
  return {
    id: "00000000-0000-4000-8000-00000000000a",
    name: "Avery",
    sortOrder: 0,
    workingHours: everyDay("09:00", "17:00"),
    breaks: [],
    timeOff: [],
    bookings: [],
    ...overrides,
  };
}

export function query(overrides: Partial<SlotQuery> = {}): SlotQuery {
  return {
    timezone: CHICAGO,
    service: { durationMin: 60, bufferBeforeMin: 0, bufferAfterMin: 0 },
    staff: [staffMember()],
    now: at("2026-05-01", "00:00"),
    from: "2026-05-11",
    to: "2026-05-11",
    stepMin: 15,
    minNoticeMin: 0,
    horizonDays: 365,
    ...overrides,
  };
}

/** Slot starts as local "HH:mm" in a zone. */
export const times = (slots: Slot[], zone = CHICAGO) =>
  slots.map((s) => localTimeOf(s.start, zone));

/** "HH:mm" from start to end (inclusive) every step minutes. */
export function wallRange(start: string, end: string, step = 15): string[] {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const out: string[] = [];
  for (let m = toMin(start); m <= toMin(end); m += step) {
    out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  }
  return out;
}
