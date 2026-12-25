// Working hours, breaks and time off (PRD F4), read and written inside withTenant. The actions
// decide who may change whose (owner: everyone; staff: their own breaks and time off, F4.5).

import { and, asc, desc, eq, gt, inArray, lt } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookings, breaks, clients, services, staff, timeOff, workingHours } from "@/lib/db/schema";
import { ACTIVE_BOOKING_STATUSES } from "@/lib/db/values";
import type { TimeOffInput, WeeklyRange } from "./forms";

/**
 * Who may change a person's schedule (F4.5, F12.3): the owner, anyone's; staff, their own breaks
 * and time off, and never working hours.
 */
export function mayEditSchedule(
  access: { role: "owner" | "staff"; staffId: string | null },
  staffId: string,
  what: "hours" | "breaks" | "timeOff",
): boolean {
  if (access.role === "owner") return true;
  if (what === "hours") return false;
  return access.staffId !== null && access.staffId === staffId;
}

const hhmm = (t: string) => t.slice(0, 5);

export type TimeOffItem = {
  id: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  reason: string | null;
};

export type Schedule = {
  hours: WeeklyRange[];
  breaks: WeeklyRange[];
  /** Time off that hasn't ended, soonest first, then the last few that have. */
  upcoming: TimeOffItem[];
  past: TimeOffItem[];
};

/** A staff member's week and time off; null when the ID isn't this business's. */
export async function loadSchedule(tx: Tx, staffId: string, now: Date): Promise<Schedule | null> {
  const [person] = await tx.select({ id: staff.id }).from(staff).where(eq(staff.id, staffId));
  if (!person) return null;
  const order = [asc(workingHours.weekday), asc(workingHours.startLocal)] as const;
  const hours = await tx
    .select()
    .from(workingHours)
    .where(eq(workingHours.staffId, staffId))
    .orderBy(...order);
  const rests = await tx
    .select()
    .from(breaks)
    .where(eq(breaks.staffId, staffId))
    .orderBy(asc(breaks.weekday), asc(breaks.startLocal));
  const item = (t: typeof timeOff.$inferSelect): TimeOffItem => ({
    id: t.id,
    startsAt: t.startsAt.toISOString(),
    endsAt: t.endsAt.toISOString(),
    allDay: t.allDay,
    reason: t.reason,
  });
  const upcoming = await tx
    .select()
    .from(timeOff)
    .where(and(eq(timeOff.staffId, staffId), gt(timeOff.endsAt, now)))
    .orderBy(asc(timeOff.startsAt));
  const past = await tx
    .select()
    .from(timeOff)
    .where(and(eq(timeOff.staffId, staffId), lt(timeOff.endsAt, now)))
    .orderBy(desc(timeOff.startsAt))
    .limit(5);
  return {
    hours: hours.map((h) => ({
      weekday: h.weekday,
      start: hhmm(h.startLocal),
      end: hhmm(h.endLocal),
      label: "",
    })),
    breaks: rests.map((b) => ({
      weekday: b.weekday,
      start: hhmm(b.startLocal),
      end: hhmm(b.endLocal),
      label: b.label,
    })),
    upcoming: upcoming.map(item),
    past: past.map(item),
  };
}

/** Replaces a person's whole week of hours or breaks with the given ranges. */
export async function replaceWeekly(
  tx: Tx,
  input: { tenantId: string; staffId: string; kind: "hours" | "breaks"; ranges: WeeklyRange[] },
): Promise<void> {
  if (input.kind === "hours") {
    await tx.delete(workingHours).where(eq(workingHours.staffId, input.staffId));
    if (input.ranges.length > 0) {
      await tx.insert(workingHours).values(
        input.ranges.map((r) => ({
          tenantId: input.tenantId,
          staffId: input.staffId,
          weekday: r.weekday,
          startLocal: r.start,
          endLocal: r.end,
        })),
      );
    }
    return;
  }
  await tx.delete(breaks).where(eq(breaks.staffId, input.staffId));
  if (input.ranges.length > 0) {
    await tx.insert(breaks).values(
      input.ranges.map((r) => ({
        tenantId: input.tenantId,
        staffId: input.staffId,
        weekday: r.weekday,
        startLocal: r.start,
        endLocal: r.end,
        label: r.label,
      })),
    );
  }
}

export type Conflict = {
  id: string;
  startsAt: string;
  endsAt: string;
  client: string;
  service: string;
};

/**
 * Active bookings of this person that the time off would overlap (F24). Overlap is by the
 * appointment itself; buffers don't make a conflict.
 */
export async function timeOffConflicts(
  tx: Tx,
  input: { staffId: string; startsAt: Date; endsAt: Date },
): Promise<Conflict[]> {
  const rows = await tx
    .select({
      id: bookings.id,
      startAt: bookings.startAt,
      endAt: bookings.endAt,
      firstName: clients.firstName,
      lastName: clients.lastName,
      service: services.name,
    })
    .from(bookings)
    .innerJoin(clients, eq(clients.id, bookings.clientId))
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .where(
      and(
        eq(bookings.staffId, input.staffId),
        inArray(bookings.status, [...ACTIVE_BOOKING_STATUSES]),
        lt(bookings.startAt, input.endsAt),
        gt(bookings.endAt, input.startsAt),
      ),
    )
    .orderBy(asc(bookings.startAt));
  return rows.map((r) => ({
    id: r.id,
    startsAt: r.startAt.toISOString(),
    endsAt: r.endAt.toISOString(),
    client: `${r.firstName} ${r.lastName}`,
    service: r.service,
  }));
}

export type AddTimeOffResult =
  { ok: true; id: string; kept: number } | { ok: false; code: "CONFLICTS"; conflicts: Conflict[] };

/**
 * Adds time off. If it overlaps bookings and the person hasn't confirmed, nothing is saved and
 * the bookings come back to list; once confirmed it is saved and the bookings stay as they are
 * (they are never canceled automatically, F24).
 */
export async function addTimeOff(
  tx: Tx,
  input: { tenantId: string; staffId: string; value: TimeOffInput; confirmed: boolean },
): Promise<AddTimeOffResult> {
  const conflicts = await timeOffConflicts(tx, {
    staffId: input.staffId,
    startsAt: input.value.startsAt,
    endsAt: input.value.endsAt,
  });
  if (conflicts.length > 0 && !input.confirmed) return { ok: false, code: "CONFLICTS", conflicts };
  const [row] = await tx
    .insert(timeOff)
    .values({ tenantId: input.tenantId, staffId: input.staffId, ...input.value })
    .returning({ id: timeOff.id });
  return { ok: true, id: row!.id, kept: conflicts.length };
}

/** Removes time off; false when it isn't there (or isn't this person's, for staff). */
export async function deleteTimeOff(
  tx: Tx,
  input: { id: string; staffId: string | null },
): Promise<boolean> {
  const rows = await tx
    .delete(timeOff)
    .where(
      and(eq(timeOff.id, input.id), input.staffId ? eq(timeOff.staffId, input.staffId) : undefined),
    )
    .returning({ id: timeOff.id });
  return rows.length > 0;
}
