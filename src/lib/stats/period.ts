// The Stats period (PRD F15.1) and the period it is compared with (F15.3). Pure: `today` is the
// business's local date, passed in. Dates are inclusive local days in the business's zone.

import { DateTime } from "luxon";
import { addDays, type LocalDate } from "@/lib/dates";

export const PERIOD_KEYS = ["week", "7d", "month", "30d", "custom"] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  week: "This week",
  "7d": "Last 7 days",
  month: "This month",
  "30d": "Last 30 days",
  custom: "Custom",
};

export type Period = {
  key: PeriodKey;
  from: LocalDate;
  to: LocalDate;
  /** The same number of days just before, or the previous calendar month for a month. */
  previous: { from: LocalDate; to: LocalDate };
  /** "last week", "the previous 7 days", "April": what a change is measured against. */
  previousLabel: string;
  days: number;
  /** Set when the custom dates were unusable and the default was used instead. */
  note?: string;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;

const d = (s: LocalDate) => DateTime.fromISO(s, { zone: "UTC" });
const iso = (t: DateTime) => t.toISODate()!;
const realDate = (s: string | undefined): s is string => !!s && DATE.test(s) && d(s).isValid;
export const daysBetween = (from: LocalDate, to: LocalDate) => d(to).diff(d(from), "days").days + 1;

function sameLengthBefore(from: LocalDate, days: number) {
  return { from: addDays(from, -days), to: addDays(from, -1) };
}

export function periodFor(
  params: { period?: string; from?: string; to?: string },
  today: LocalDate,
): Period {
  const key = (PERIOD_KEYS as readonly string[]).includes(params.period ?? "")
    ? (params.period as PeriodKey)
    : "30d";
  const t = d(today);

  if (key === "week") {
    const from = iso(t.startOf("week")); // Luxon weeks start on Monday.
    return {
      key,
      from,
      to: addDays(from, 6),
      previous: sameLengthBefore(from, 7),
      previousLabel: "last week",
      days: 7,
    };
  }
  if (key === "month") {
    const start = t.startOf("month");
    const last = start.minus({ months: 1 });
    return {
      key,
      from: iso(start),
      to: iso(t.endOf("month")),
      previous: { from: iso(last), to: iso(last.endOf("month")) },
      previousLabel: last.setLocale("en-US").toFormat("LLLL"),
      days: t.daysInMonth!,
    };
  }
  if (key === "custom") {
    const { from, to } = params;
    if (realDate(from) && realDate(to) && from <= to && daysBetween(from, to) <= MAX_DAYS) {
      const days = daysBetween(from, to);
      return {
        key,
        from,
        to,
        previous: sameLengthBefore(from, days),
        previousLabel: days === 1 ? "the day before" : `the previous ${days} days`,
        days,
      };
    }
    const fallback = periodFor({ period: "30d" }, today);
    return {
      ...fallback,
      note: "Those dates didn't work (a start, an end on or after it, at most a year), so this is the last 30 days.",
    };
  }
  const days = key === "7d" ? 7 : 30;
  const from = addDays(today, -(days - 1));
  return {
    key,
    from,
    to: today,
    previous: sameLengthBefore(from, days),
    previousLabel: `the previous ${days} days`,
    days,
  };
}

/** Every local date from `from` to `to`, inclusive. */
export function datesIn(from: LocalDate, to: LocalDate): LocalDate[] {
  const out: LocalDate[] = [];
  for (let x = from; x <= to; x = addDays(x, 1)) out.push(x);
  return out;
}
