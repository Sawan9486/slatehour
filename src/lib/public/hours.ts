// The business's opening hours, as shown on the booking home: for each weekday, the union of the
// given ranges (the advertised hours from tenant copy, or else the active staff's working
// ranges). Pure.

import { formatClock, fromMinutes, toMinutes } from "@/lib/clock";

export type WeeklyRangeRow = { weekday: number; start: string; end: string };

export type OpeningDay = {
  /** ISO weekday, Monday = 1. */
  weekday: number;
  name: string;
  /** Merged ranges as "HH:mm", empty when closed. */
  ranges: Array<{ start: string; end: string }>;
};

const NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function openingHours(rows: readonly WeeklyRangeRow[]): OpeningDay[] {
  return NAMES.map((name, i) => {
    const weekday = i + 1;
    const spans = rows
      .filter((r) => r.weekday === weekday)
      .map((r) => [toMinutes(r.start), toMinutes(r.end)] as const)
      .sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [];
    for (const [s, e] of spans) {
      const last = merged.at(-1);
      if (last && s <= last[1]) last[1] = Math.max(last[1], e);
      else merged.push([s, e]);
    }
    return {
      weekday,
      name,
      ranges: merged.map(([s, e]) => ({ start: fromMinutes(s), end: fromMinutes(e) })),
    };
  });
}

/** Runs of days with the same hours: "Tuesday – Friday", as in DEMO_DATA.md's tables. */
export function groupOpeningDays(days: readonly OpeningDay[]): Array<{
  label: string;
  hours: string;
}> {
  const text = (d: OpeningDay) =>
    d.ranges.length === 0
      ? "Closed"
      : d.ranges.map((r) => `${formatClock(r.start)} – ${formatClock(r.end)}`).join(", ");
  const out: Array<{ label: string; hours: string }> = [];
  let i = 0;
  while (i < days.length) {
    let j = i;
    while (j + 1 < days.length && text(days[j + 1]!) === text(days[i]!)) j += 1;
    out.push({
      label: i === j ? days[i]!.name : `${days[i]!.name} – ${days[j]!.name}`,
      hours: text(days[i]!),
    });
    i = j + 1;
  }
  return out;
}
