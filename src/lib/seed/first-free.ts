// What a visitor sees right after a seed: for each service, the first free time and how many
// times are open in the first two weeks, from the real availability engine over the seeded rows.
// Pure (no database, no clock). Used by the seed tests.

import { computeSlots, type StaffAvailability } from "@/lib/availability";
import { addDays, type LocalDate } from "@/lib/dates";
import type { TenantDef } from "./data";
import type { SeedRows } from "./generate";

export type FirstFree = {
  service: string;
  durationMin: number;
  /** The first open start, or null if none in the window. */
  firstStart: Date | null;
  /** Its local date. */
  firstDate: LocalDate | null;
  /** Whole days from the seed date to the first open start (0 = the seed date). */
  daysOut: number | null;
  /** Open start times ("anyone available") in the first 14 days. */
  slots: number;
  /** Days in the first 14 with at least one open start. */
  days: number;
};

const ACTIVE = new Set(["confirmed", "pending_payment"]);

function localDate(t: Date, zone: string): LocalDate {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(t);
}

const daysBetween = (a: LocalDate, b: LocalDate) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function firstFreeTimes(
  def: TenantDef,
  rows: SeedRows,
  today: LocalDate,
  now: Date,
): FirstFree[] {
  const zone = def.timezone;
  const out: FirstFree[] = [];
  for (const service of rows.services) {
    const staffIds = new Set(
      rows.staffServices.filter((l) => l.serviceId === service.id).map((l) => l.staffId),
    );
    const staff: StaffAvailability[] = rows.staff
      .filter((s) => staffIds.has(s.id!))
      .map((s) => ({
        id: s.id!,
        name: s.displayName,
        sortOrder: s.sortOrder ?? 0,
        workingHours: rows.workingHours
          .filter((h) => h.staffId === s.id)
          .map((h) => ({ weekday: h.weekday, start: h.startLocal, end: h.endLocal })),
        breaks: rows.breaks
          .filter((b) => b.staffId === s.id)
          .map((b) => ({ weekday: b.weekday, start: b.startLocal, end: b.endLocal })),
        timeOff: rows.timeOff
          .filter((t) => t.staffId === s.id)
          .map((t) => ({ start: t.startsAt, end: t.endsAt })),
        bookings: rows.bookings
          .filter(
            (b) =>
              b.staffId === s.id &&
              ACTIVE.has(b.status!) &&
              (b.status !== "pending_payment" || (b.holdExpiresAt ?? now) > now),
          )
          .map((b) => ({ start: b.startAt, blockStart: b.blockStartAt, blockEnd: b.blockEndAt })),
      }));
    const slots = computeSlots({
      timezone: zone,
      service: {
        durationMin: service.durationMin,
        bufferBeforeMin: service.bufferBeforeMin ?? 0,
        bufferAfterMin: service.bufferAfterMin ?? 0,
      },
      staff,
      now,
      from: today,
      to: addDays(today, 13),
      stepMin: 15,
      minNoticeMin: def.minNoticeMinutes,
      horizonDays: def.horizonDays,
    });
    const first = slots[0] ? localDate(slots[0].start, zone) : null;
    out.push({
      service: service.name,
      durationMin: service.durationMin,
      firstStart: slots[0]?.start ?? null,
      firstDate: first,
      daysOut: first ? daysBetween(today, first) : null,
      slots: slots.length,
      days: new Set(slots.map((s) => localDate(s.start, zone))).size,
    });
  }
  return out;
}
