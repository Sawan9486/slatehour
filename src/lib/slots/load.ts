// Reads what the engine needs for one tenant, one service and up to 14 days, inside withTenant
// (row security applies). Returns null when the service or the chosen staff member isn't
// bookable here: inactive, not this tenant's, or not doing this service (all 404, never 403).
//
// Bookings that block time: confirmed, and pending payment whose hold hasn't expired at `now`.
// An expired hold is free even before the expire-holds job marks it.

import { and, asc, eq, gt, inArray, lt, ne, or } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import {
  bookings,
  breaks,
  services,
  staff,
  staffServices,
  tenants,
  timeOff,
  workingHours,
} from "@/lib/db/schema";
import { blockReachDays, type SlotQuery, type StaffAvailability } from "@/lib/availability";
import { addDays, startOfLocalDay } from "@/lib/dates";
import type { AvailabilityParams } from "./params";

export async function loadSlotQuery(
  tx: Tx,
  tenantId: string,
  params: AvailabilityParams,
  now: Date,
  /** A booking to leave out: the one being rescheduled doesn't block its own new time. */
  options: { excludeBookingId?: string } = {},
): Promise<SlotQuery | null> {
  const [tenant] = await tx
    .select({
      timezone: tenants.timezone,
      minNoticeMinutes: tenants.minNoticeMinutes,
      horizonDays: tenants.horizonDays,
      slotStepMinutes: tenants.slotStepMinutes,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!tenant) return null;

  const [service] = await tx
    .select({
      durationMin: services.durationMin,
      bufferBeforeMin: services.bufferBeforeMin,
      bufferAfterMin: services.bufferAfterMin,
    })
    .from(services)
    .where(and(eq(services.id, params.serviceId), eq(services.active, true)));
  if (!service) return null;

  const people = await tx
    .select({ id: staff.id, name: staff.displayName, sortOrder: staff.sortOrder })
    .from(staff)
    .innerJoin(
      staffServices,
      and(eq(staffServices.staffId, staff.id), eq(staffServices.serviceId, params.serviceId)),
    )
    .where(
      and(
        eq(staff.active, true),
        params.staffId === "any" ? undefined : eq(staff.id, params.staffId),
      ),
    )
    .orderBy(asc(staff.sortOrder), asc(staff.id));
  if (params.staffId !== "any" && people.length === 0) return null;

  const ids = people.map((p) => p.id);
  // At least the days the engine builds working time for (blockReachDays), so a block that
  // crosses midnight at either edge sees the bookings and time off there.
  const reach = blockReachDays(service);
  const windowStart = startOfLocalDay(addDays(params.from, -reach), tenant.timezone);
  const windowEnd = startOfLocalDay(addDays(params.to, reach + 1), tenant.timezone);

  // One query after another: they share the transaction's connection.
  const none = ids.length === 0;
  const hours = none
    ? []
    : await tx.select().from(workingHours).where(inArray(workingHours.staffId, ids));
  const breakRows = none ? [] : await tx.select().from(breaks).where(inArray(breaks.staffId, ids));
  const offRows = none
    ? []
    : await tx
        .select()
        .from(timeOff)
        .where(
          and(
            inArray(timeOff.staffId, ids),
            lt(timeOff.startsAt, windowEnd),
            gt(timeOff.endsAt, windowStart),
          ),
        );
  const bookingRows = none
    ? []
    : await tx
        .select({
          staffId: bookings.staffId,
          startAt: bookings.startAt,
          blockStartAt: bookings.blockStartAt,
          blockEndAt: bookings.blockEndAt,
        })
        .from(bookings)
        .where(
          and(
            inArray(bookings.staffId, ids),
            lt(bookings.blockStartAt, windowEnd),
            gt(bookings.blockEndAt, windowStart),
            or(
              eq(bookings.status, "confirmed"),
              and(eq(bookings.status, "pending_payment"), gt(bookings.holdExpiresAt, now)),
            ),
            options.excludeBookingId ? ne(bookings.id, options.excludeBookingId) : undefined,
          ),
        );

  const staffList: StaffAvailability[] = people.map((p) => ({
    id: p.id,
    name: p.name,
    sortOrder: p.sortOrder,
    workingHours: hours
      .filter((h) => h.staffId === p.id)
      .map((h) => ({ weekday: h.weekday, start: h.startLocal, end: h.endLocal })),
    breaks: breakRows
      .filter((b) => b.staffId === p.id)
      .map((b) => ({ weekday: b.weekday, start: b.startLocal, end: b.endLocal })),
    timeOff: offRows
      .filter((t) => t.staffId === p.id)
      .map((t) => ({ start: t.startsAt, end: t.endsAt })),
    bookings: bookingRows
      .filter((b) => b.staffId === p.id)
      .map((b) => ({ start: b.startAt, blockStart: b.blockStartAt, blockEnd: b.blockEndAt })),
  }));

  return {
    timezone: tenant.timezone,
    service,
    staff: staffList,
    now,
    from: params.from,
    to: params.to,
    stepMin: tenant.slotStepMinutes,
    minNoticeMin: tenant.minNoticeMinutes,
    horizonDays: tenant.horizonDays,
  };
}
