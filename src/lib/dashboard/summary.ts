// Today's three plain lines (DESIGN.md section 7: "14 bookings, 2 pending payment, first at 9:00",
// no KPI cards). Pure: the day comes from buildDay, `now` is a parameter.
import { clockOf } from "@/lib/public/slot-format";
import { wholeDayOff, type Day } from "./day";

// No-break spaces keep each phrase on one line ("first at 10:00 AM", "Priya is off").
const NB = "\u00a0";
const keep = (phrase: string) => phrase.replaceAll(" ", NB);
const plural = (n: number, one: string, many: string) => keep(`${n} ${n === 1 ? one : many}`);

function list(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export type TodaySummary = { counts: string; next: string; people: string };

export function todaySummary(day: Day, zone: string, now: Date): TodaySummary {
  const { count, pending, firstStart } = day.summary;
  const counts =
    count === 0
      ? "No bookings."
      : [
          plural(count, "booking", "bookings"),
          pending > 0 ? keep(`${pending} pending payment`) : null,
          firstStart ? keep(`first at ${clockOf(firstStart, zone)}`) : null,
        ]
          .filter(Boolean)
          .join(", ") + ".";

  const upcoming = day.columns
    .flatMap((c) => c.bookings.map((b) => ({ ...b, staff: c.name })))
    .filter((b) => b.startAt.getTime() >= now.getTime())
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const n = upcoming[0];
  const next =
    count === 0
      ? "Nothing booked yet."
      : n
        ? `Next: ${keep(n.clientName)} ${keep(`at ${clockOf(n.startAt, zone)}`)}, ${n.serviceName} ${keep(`with ${n.staff}.`)}`
        : "No more bookings today.";

  const working = day.columns.filter((c) => c.working.length > 0 && !wholeDayOff(c));
  const off = day.columns.filter((c) => c.working.length === 0 || wholeDayOff(c));
  const people =
    working.length === 0
      ? "Nobody is working."
      : `${list(working.map((c) => c.name))} ${keep(`${working.length === 1 ? "is" : "are"} working`)}` +
        (off.length > 0
          ? `; ${list(off.map((c) => c.name))}${NB}${keep(`${off.length === 1 ? "is" : "are"} off.`)}`
          : ".");
  return { counts, next, people };
}
