// How time off reads in a list: "Tue, Jun 2, all day", "Tue, Jun 2 to Fri, Jun 5",
// "Tue, Jun 2, 1:00 PM to 5:00 PM". Intl only, so the browser can use it too.

import { clockOf, shortDateOf } from "@/lib/public/slot-format";

export function timeOffLabel(
  t: { startsAt: string; endsAt: string; allDay: boolean },
  zone: string,
): string {
  const first = shortDateOf(t.startsAt, zone);
  if (t.allDay) {
    // An all-day end is the start of the day after the last day.
    const last = shortDateOf(new Date(new Date(t.endsAt).getTime() - 1), zone);
    return first === last ? `${first}, all day` : `${first} to ${last}, all day`;
  }
  const last = shortDateOf(t.endsAt, zone);
  return first === last
    ? `${first}, ${clockOf(t.startsAt, zone)} to ${clockOf(t.endsAt, zone)}`
    : `${first}, ${clockOf(t.startsAt, zone)} to ${last}, ${clockOf(t.endsAt, zone)}`;
}
