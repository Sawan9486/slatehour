// Wall-clock time in a tenant's IANA zone, converted with Luxon. Everything stored is UTC.

import { DateTime } from "luxon";

export type LocalDate = string; // YYYY-MM-DD
export type LocalTime = string; // HH:mm

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}(:\d{2})?$/;

function day(date: LocalDate, zone: string): DateTime {
  if (!DATE.test(date)) throw new Error(`Expected YYYY-MM-DD, got "${date}"`);
  const d = DateTime.fromISO(date, { zone });
  if (!d.isValid) throw new Error(`Invalid date "${date}" in ${zone}`);
  return d;
}

/**
 * The instant a local wall-clock time happens in a zone, or null when that time doesn't exist
 * (the hour skipped when clocks go forward). On the repeated hour when clocks go back it returns
 * the earlier instant, so a wall-clock time is counted once (PRD F5.6).
 */
export function localToUtc(date: LocalDate, time: LocalTime, zone: string): Date | null {
  if (!TIME.test(time)) throw new Error(`Expected HH:mm, got "${time}"`);
  const t = DateTime.fromISO(`${date}T${time}`, { zone });
  if (!t.isValid) throw new Error(`Invalid time ${date} ${time} in ${zone}`);
  if (t.toFormat("yyyy-MM-dd HH:mm") !== `${date} ${time.slice(0, 5)}`) return null;
  const earliest = t
    .getPossibleOffsets()
    .reduce((first, d) => (d.toMillis() < first.toMillis() ? d : first), t);
  return earliest.toJSDate();
}

/** Start of the local day (midnight, or the first instant after it on a clock change). */
export function startOfLocalDay(date: LocalDate, zone: string): Date {
  return day(date, zone).startOf("day").toJSDate();
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return DateTime.fromISO(date, { zone: "UTC" }).plus({ days }).toISODate()!;
}

/** ISO weekday of a calendar date, Monday = 1. */
export function isoWeekday(date: LocalDate): number {
  return DateTime.fromISO(date, { zone: "UTC" }).weekday;
}

export function localDateOf(instant: Date, zone: string): LocalDate {
  return DateTime.fromJSDate(instant, { zone }).toISODate()!;
}

export function localTimeOf(instant: Date, zone: string): LocalTime {
  return DateTime.fromJSDate(instant, { zone }).toFormat("HH:mm");
}

/** Minutes since local midnight, by the wall clock. */
export function localMinutesOf(instant: Date, zone: string): number {
  const t = DateTime.fromJSDate(instant, { zone });
  return t.hour * 60 + t.minute;
}

export function minutesToTime(minutes: number): LocalTime {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function timeToMinutes(time: LocalTime): number {
  if (!TIME.test(time)) throw new Error(`Expected HH:mm, got "${time}"`);
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

export function addMinutes(instant: Date, minutes: number): Date {
  return new Date(instant.getTime() + minutes * 60_000);
}
