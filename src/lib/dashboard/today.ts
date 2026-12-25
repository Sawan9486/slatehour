// What the Today page shows. Normally today. When the business is closed today (nobody works and
// nothing is booked), the next open day's calendar instead, clearly dated, so the page is never
// an empty grid. A staff member gets the next day they work themselves.

import type { Access } from "@/lib/auth/require-role";
import type { Tx } from "@/lib/db";
import { addDays, localDateOf, type LocalDate } from "@/lib/dates";
import { loadCalendar, ownStaff, type CalendarData } from "./calendar-load";
import { buildDay, isOpenDay, loadDay } from "./day";
import type { TenantFacts } from "./queries";
import { todaySummary, type TodaySummary } from "./summary";

/** How far ahead to look. Longer than any closure in a normal book; then today is shown as it is. */
const LOOK_AHEAD_DAYS = 21;

export type TodayView = {
  today: LocalDate;
  /** The day on the calendar: today, or the next open day when `closed`. */
  shown: LocalDate;
  closed: boolean;
  data: CalendarData;
  summary: TodaySummary;
};

export async function loadToday(
  tx: Tx,
  input: { access: Pick<Access, "role" | "staffId">; tenant: TenantFacts; now: Date },
): Promise<TodayView> {
  const { access, tenant, now } = input;
  const zone = tenant.timezone;
  const own = ownStaff(access);
  const today = localDateOf(now, zone);
  const dayOf = async (date: LocalDate, staffId: string | null) =>
    buildDay(await loadDay(tx, { date, zone, now, staffId }));

  // Closed is about the whole business, whoever is looking.
  let shown = today;
  if (!isOpenDay(await dayOf(today, null))) {
    for (let d = 1; d <= LOOK_AHEAD_DAYS; d += 1) {
      const date = addDays(today, d);
      if (isOpenDay(await dayOf(date, own))) {
        shown = date;
        break;
      }
    }
  }
  return {
    today,
    shown,
    closed: shown !== today,
    data: await loadCalendar(tx, { access, tenant, date: shown, kind: "day", staffId: null, now }),
    summary: todaySummary(await dayOf(shown, own), zone, now),
  };
}
