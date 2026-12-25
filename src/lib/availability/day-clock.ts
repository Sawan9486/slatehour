// One local calendar day in an IANA zone, as instants (epoch ms). Wall-clock minutes of the day
// (0 = midnight, 1440 = the next midnight) turn into instants here and nowhere else in the
// engine. On a day without a clock change that is plain arithmetic; on a change day each minute
// goes through Luxon, which knows the zone's rules.
//
// Clock changes (PRD F5.5, F5.6):
// - Spring forward: wall times in the skipped hour don't exist. `at` returns null for them;
//   `atOrNext` returns the instant the clocks jump (every skipped time maps to that one instant).
// - Fall back: wall times in the repeated hour happen twice. `at` returns the first or the second
//   occurrence, as asked.

import { DateTime } from "luxon";

export type Pick = "earliest" | "latest";

export type DayClock = {
  readonly date: string;
  /** ISO weekday, Monday = 1. */
  readonly weekday: number;
  /** First instant of the day, and first instant of the next day. */
  readonly start: number;
  readonly end: number;
  /** The instant a wall-clock minute happens, or null when it doesn't exist that day. */
  at(minute: number, pick: Pick): number | null;
  /** Like `at`, but a minute that doesn't exist gives the instant the clocks jump past it. */
  atOrNext(minute: number, pick: Pick): number;
};

const MINUTE = 60_000;
export const MINUTES_PER_DAY = 1440;

export function dayClock(date: string, zone: string): DayClock {
  const first = DateTime.fromISO(date, { zone }).startOf("day");
  if (!first.isValid || first.toISODate() !== date) {
    throw new RangeError(`Not a date in ${zone}: "${date}"`);
  }
  const next = first.plus({ days: 1 }).startOf("day");
  const start = first.toMillis();
  const end = next.toMillis();
  // The same offset all day, starting at midnight itself: no clock change today.
  const steady = first.offset === next.offset && first.hour === 0 && first.minute === 0;
  const midnight = Date.UTC(first.year, first.month - 1, first.day) - first.offset * MINUTE;

  function at(minute: number, pick: Pick): number | null {
    if (minute === MINUTES_PER_DAY) return end;
    if (steady) return midnight + minute * MINUTE;
    const local = DateTime.fromObject(
      {
        year: first.year,
        month: first.month,
        day: first.day,
        hour: Math.floor(minute / 60),
        minute: minute % 60,
      },
      { zone },
    );
    if (local.hour * 60 + local.minute !== minute) return null;
    const options = local.getPossibleOffsets().map((d) => d.toMillis());
    return pick === "earliest" ? Math.min(...options) : Math.max(...options);
  }

  function atOrNext(minute: number, pick: Pick): number {
    for (let m = minute; m < MINUTES_PER_DAY; m++) {
      const t = at(m, pick);
      if (t !== null) return t;
    }
    return end;
  }

  return { date, weekday: first.weekday, start, end, at, atOrNext };
}

/** "09:00", "09:00:00" or "24:00:00" (Postgres `time`) to minutes after midnight, with seconds
 *  as a fraction. */
export function wallMinutes(time: string): number {
  const m = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if (!m) throw new RangeError(`Expected HH:mm or HH:mm:ss, got "${time}"`);
  const value = Number(m[1]) * 60 + Number(m[2]) + Number(m[3] ?? 0) / 60;
  if (Number(m[2]) > 59 || Number(m[3] ?? 0) > 59 || value > MINUTES_PER_DAY) {
    throw new RangeError(`Not a time of day: "${time}"`);
  }
  return value;
}
