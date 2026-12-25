// The settings forms' rules (PRD F3, F4), as pure parsers: FormData-like input in, values or
// field errors out, in plain English. The database has the same rules as check constraints;
// these give the person a message next to the field instead of a refused save.

import { z } from "zod";
import { addDays, localToUtc, startOfLocalDay, type LocalDate } from "@/lib/dates";

export type Fields = Record<string, string | undefined>;
export type Parsed<T> = { ok: true; value: T } | { ok: false; fieldErrors: Record<string, string> };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID = z.uuid();

const text = (v: string | undefined) => (v ?? "").trim();
const isOn = (v: string | undefined) => v === "on" || v === "true" || v === "1";

/** "85", "85.5", "$1,250.00" to cents; null if it isn't an amount. */
export function dollarsToCents(v: string): number | null {
  const s = v.replace(/[$,\s]/g, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

function wholeNumber(v: string | undefined): number | null {
  const s = text(v);
  return /^\d{1,4}$/.test(s) ? Number(s) : null;
}

// ---------------------------------------------------------------------------------------------
// Services (F3.1)

export type ServiceInput = {
  name: string;
  description: string;
  category: string;
  durationMin: number;
  priceCents: number;
  depositCents: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  active: boolean;
  sortOrder: number;
};

export function parseService(f: Fields, opts: { depositsAllowed: boolean }): Parsed<ServiceInput> {
  const e: Record<string, string> = {};
  const name = text(f.name);
  if (name.length < 2 || name.length > 60) e.name = "Enter a name of 2 to 60 characters.";
  const description = text(f.description);
  if (description.length > 280) e.description = "Keep the description to 280 characters.";
  const category = text(f.category);
  if (category.length < 1 || category.length > 40)
    e.category = "Enter a group of up to 40 characters, such as Color.";

  const duration = wholeNumber(f.durationMin);
  if (duration === null || duration < 10 || duration > 480 || duration % 5 !== 0) {
    e.durationMin = "Enter 10 to 480 minutes, in steps of 5.";
  }
  const price = dollarsToCents(text(f.price));
  if (price === null || price > 500_000) e.price = "Enter a price from $0 to $5,000.";

  let deposit = 0;
  if (opts.depositsAllowed && text(f.deposit) !== "") {
    const d = dollarsToCents(text(f.deposit));
    if (d === null) e.deposit = "Enter an amount, or leave it empty for no deposit.";
    else if (price !== null && d > price) e.deposit = "The deposit can't be more than the price.";
    else deposit = d;
  }

  const before = wholeNumber(f.bufferBeforeMin || "0");
  if (before === null || before > 60) e.bufferBeforeMin = "Enter 0 to 60 minutes.";
  const after = wholeNumber(f.bufferAfterMin || "0");
  if (after === null || after > 60) e.bufferAfterMin = "Enter 0 to 60 minutes.";
  const sort = wholeNumber(f.sortOrder || "0");
  if (sort === null || sort > 999) e.sortOrder = "Enter a number from 0 to 999.";

  if (Object.keys(e).length > 0) return { ok: false, fieldErrors: e };
  return {
    ok: true,
    value: {
      name,
      description,
      category,
      durationMin: duration!,
      priceCents: price!,
      depositCents: deposit,
      bufferBeforeMin: before!,
      bufferAfterMin: after!,
      active: isOn(f.active),
      sortOrder: sort!,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Staff (F3.3)

export type StaffInput = {
  displayName: string;
  credentials: string | null;
  bio: string;
  initials: string;
  active: boolean;
  sortOrder: number;
  serviceIds: string[];
};

/** "Marisol" -> "M", "Hannah Reyes" -> "HR". */
export function initialsOf(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase());
  return (letters.length > 1 ? letters[0]! + letters.at(-1)! : (letters[0] ?? "?")).slice(0, 2);
}

export function parseStaff(f: Fields, serviceIds: string[]): Parsed<StaffInput> {
  const e: Record<string, string> = {};
  const displayName = text(f.displayName);
  if (displayName.length < 1 || displayName.length > 60)
    e.displayName = "Enter a name of up to 60 characters.";
  const credentials = text(f.credentials);
  if (credentials.length > 40) e.credentials = "Keep credentials to 40 characters, such as DPT.";
  const bio = text(f.bio);
  if (bio.length > 200) e.bio = "Keep the bio to 200 characters.";
  const sort = wholeNumber(f.sortOrder || "0");
  if (sort === null || sort > 999) e.sortOrder = "Enter a number from 0 to 999.";
  const ids = [...new Set(serviceIds)];
  if (!ids.every((id) => UUID.safeParse(id).success)) e.services = "Choose services from the list.";
  if (Object.keys(e).length > 0) return { ok: false, fieldErrors: e };
  return {
    ok: true,
    value: {
      displayName,
      credentials: credentials || null,
      bio,
      initials: initialsOf(displayName),
      active: isOn(f.active),
      sortOrder: sort!,
      serviceIds: ids,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Weekly ranges: working hours and breaks (F4.1, F4.2, F4.4)

export type WeeklyRange = { weekday: number; start: string; end: string; label: string };

export const WEEKDAYS = [
  [1, "Monday"],
  [2, "Tuesday"],
  [3, "Wednesday"],
  [4, "Thursday"],
  [5, "Friday"],
  [6, "Saturday"],
  [7, "Sunday"],
] as const;

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/**
 * Reads rows named `r{n}-day`, `r{n}-start`, `r{n}-end` (and `r{n}-label` for breaks). A row with
 * both times empty is skipped, so the form can keep blank rows. Errors are keyed by the row's
 * start field, or by `day{n}` for a clash between rows of one day.
 */
export function parseWeekly(f: Fields, kind: "hours" | "breaks"): Parsed<WeeklyRange[]> {
  const e: Record<string, string> = {};
  const rows: (WeeklyRange & { key: string })[] = [];
  const keys = Object.keys(f)
    .map((k) => /^r(\d{1,2})-day$/.exec(k)?.[1])
    .filter((n): n is string => n !== undefined)
    .sort((a, b) => Number(a) - Number(b));
  for (const n of keys) {
    const start = text(f[`r${n}-start`]);
    const end = text(f[`r${n}-end`]);
    if (!start && !end) continue;
    const weekday = Number(f[`r${n}-day`]);
    const key = `r${n}-start`;
    if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
      e[key] = "Choose a day.";
      continue;
    }
    if (!TIME.test(start) || !TIME.test(end)) {
      e[key] = "Enter both times, such as 09:00 and 17:00.";
      continue;
    }
    if (minutes(start) % 5 !== 0 || minutes(end) % 5 !== 0) {
      e[key] = "Use times on the 5 minutes, such as 09:05.";
      continue;
    }
    if (minutes(end) <= minutes(start)) {
      e[key] = "The end has to be after the start.";
      continue;
    }
    const label = kind === "breaks" ? text(f[`r${n}-label`]) : "";
    if (label.length > 40) {
      e[`r${n}-label`] = "Keep the label to 40 characters.";
      continue;
    }
    rows.push({ weekday, start, end, label, key });
  }

  const most = kind === "hours" ? 3 : 4;
  for (const [day, name] of WEEKDAYS) {
    const today = rows
      .filter((r) => r.weekday === day)
      .sort((a, b) => minutes(a.start) - minutes(b.start));
    if (today.length > most) {
      e[`day${day}`] =
        kind === "hours"
          ? `${name} has more than 3 ranges. Split shifts can have up to 3.`
          : `${name} has more than 4 breaks.`;
    }
    for (let i = 1; i < today.length; i++) {
      if (minutes(today[i]!.start) < minutes(today[i - 1]!.end)) {
        e[`day${day}`] =
          `${name}: ${today[i - 1]!.start} to ${today[i - 1]!.end} overlaps ${today[i]!.start} to ${today[i]!.end}.`;
      }
    }
  }
  if (Object.keys(e).length > 0) return { ok: false, fieldErrors: e };
  return {
    ok: true,
    value: rows
      .sort((a, b) => a.weekday - b.weekday || minutes(a.start) - minutes(b.start))
      .map(({ weekday, start, end, label }) => ({ weekday, start, end, label })),
  };
}

// ---------------------------------------------------------------------------------------------
// Time off (F4.3)

export type TimeOffInput = { startsAt: Date; endsAt: Date; allDay: boolean; reason: string | null };

const realDate = (d: string) =>
  DATE.test(d) && new Date(`${d}T12:00:00Z`).toISOString().startsWith(d);

/**
 * All day: from the start of the first date to the end of the last, both in the tenant's zone.
 * Otherwise from the first date and time to the last date and time. At most a year.
 */
export function parseTimeOff(f: Fields, zone: string): Parsed<TimeOffInput> {
  const e: Record<string, string> = {};
  const allDay = isOn(f.allDay);
  const startDate = text(f.startDate);
  const endDate = text(f.endDate) || startDate;
  if (!realDate(startDate)) e.startDate = "Enter the first day.";
  if (!realDate(endDate)) e.endDate = "Enter the last day.";
  const reason = text(f.reason);
  if (reason.length > 80) e.reason = "Keep the reason to 80 characters.";
  if (Object.keys(e).length > 0) return { ok: false, fieldErrors: e };

  let startsAt: Date | null;
  let endsAt: Date | null;
  if (allDay) {
    if (endDate < startDate)
      return { ok: false, fieldErrors: { endDate: "The last day can't be before the first." } };
    startsAt = startOfLocalDay(startDate as LocalDate, zone);
    endsAt = startOfLocalDay(addDays(endDate as LocalDate, 1), zone);
  } else {
    const startTime = text(f.startTime);
    const endTime = text(f.endTime);
    if (!TIME.test(startTime)) e.startTime = "Enter a start time, such as 13:00.";
    if (!TIME.test(endTime)) e.endTime = "Enter an end time, such as 17:00.";
    if (Object.keys(e).length > 0) return { ok: false, fieldErrors: e };
    startsAt = localToUtc(startDate as LocalDate, startTime, zone);
    endsAt = localToUtc(endDate as LocalDate, endTime, zone);
    if (!startsAt)
      return {
        ok: false,
        fieldErrors: { startTime: "That time doesn't exist on that day (the clocks change)." },
      };
    if (!endsAt)
      return {
        ok: false,
        fieldErrors: { endTime: "That time doesn't exist on that day (the clocks change)." },
      };
    if (endsAt <= startsAt)
      return { ok: false, fieldErrors: { endTime: "The end has to be after the start." } };
  }
  if (endsAt.getTime() - startsAt.getTime() > 366 * 86_400_000) {
    return { ok: false, fieldErrors: { endDate: "Time off can be up to a year at a time." } };
  }
  return { ok: true, value: { startsAt, endsAt, allDay, reason: reason || null } };
}
