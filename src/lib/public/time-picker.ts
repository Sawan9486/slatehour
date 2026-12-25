// What the time picker page needs, read inside withTenant: the service (active, and done by at
// least one active staff member), those staff, the 14 local days from today, and the first
// "anyone available" answer, computed the same way as GET /api/t/{slug}/availability so the page
// shows times without waiting for a fetch.

import { and, asc, eq } from "drizzle-orm";
import { DateTime } from "luxon";
import { computeSlots } from "@/lib/availability";
import { billingStanding, depositOn } from "@/lib/billing/standing";
import type { Tx } from "@/lib/db";
import { services, staff, staffServices, tenants } from "@/lib/db/schema";
import { addDays, type LocalDate } from "@/lib/dates";
import { loadSlotQuery } from "@/lib/slots/load";

export const STRIP_DAYS = 14;

export type PickerService = {
  id: string;
  name: string;
  durationMin: number;
  priceCents: number;
  depositCents: number;
};

export type PickerStaff = { id: string; name: string; initial: string; credentials: string | null };

export type PickerDay = {
  iso: LocalDate;
  weekday: string;
  weekdayLong: string;
  day: number;
  monthLong: string;
  today: boolean;
};

export type PickerSlot = { start: string; staffId: string; staffName: string };

export type TimePickerData = {
  timezone: string;
  /** Unpaid for 7 days: no new bookings (F16.10). */
  paused: boolean;
  service: PickerService;
  staff: PickerStaff[];
  days: PickerDay[];
  /** "Anyone available" over the 14 days. */
  slots: PickerSlot[];
  /** Staff with no open time in the 14 days (their tiles are disabled). */
  staffWithoutTimes: string[];
};

/** The 14 local days starting today in the tenant's zone. */
export function stripDays(now: Date, zone: string): PickerDay[] {
  const today = DateTime.fromJSDate(now, { zone }).startOf("day");
  return Array.from({ length: STRIP_DAYS }, (_, i) => {
    const d = today.plus({ days: i });
    return {
      iso: d.toISODate()!,
      weekday: d.setLocale("en-US").toFormat("ccc"),
      weekdayLong: d.setLocale("en-US").toFormat("cccc"),
      day: d.day,
      monthLong: d.setLocale("en-US").toFormat("LLLL"),
      today: i === 0,
    };
  });
}

export async function loadTimePicker(
  tx: Tx,
  tenantId: string,
  serviceId: string,
  now: Date,
  options: { excludeBookingId?: string } = {},
): Promise<TimePickerData | null> {
  const [tenant] = await tx
    .select({ timezone: tenants.timezone })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!tenant) return null;
  const [service] = await tx
    .select({
      id: services.id,
      name: services.name,
      durationMin: services.durationMin,
      priceCents: services.priceCents,
      depositCents: services.depositCents,
    })
    .from(services)
    .where(and(eq(services.id, serviceId), eq(services.active, true)));
  if (!service) return null;
  const standing = await billingStanding(tx, tenantId, now);
  const people = await tx
    .select({
      id: staff.id,
      name: staff.displayName,
      initial: staff.initials,
      credentials: staff.credentials,
    })
    .from(staff)
    .innerJoin(
      staffServices,
      and(eq(staffServices.staffId, staff.id), eq(staffServices.serviceId, serviceId)),
    )
    .where(eq(staff.active, true))
    .orderBy(asc(staff.sortOrder), asc(staff.id));
  if (people.length === 0) return null;

  const days = stripDays(now, tenant.timezone);
  const from = days[0]!.iso;
  const to = addDays(from, STRIP_DAYS - 1);
  const query = await loadSlotQuery(
    tx,
    tenantId,
    { serviceId, staffId: "any", from, to },
    now,
    options,
  );
  if (!query) return null;
  const slots = computeSlots(query);
  const staffWithoutTimes = query.staff
    .filter((member) => computeSlots({ ...query, staff: [member] }).length === 0)
    .map((member) => member.id);

  return {
    timezone: tenant.timezone,
    paused: standing.paused,
    service: { ...service, depositCents: depositOn(standing, service.depositCents) },
    staff: people,
    days,
    slots: slots.map((s) => ({
      start: s.start.toISOString(),
      staffId: s.staffId,
      staffName: s.staffName,
    })),
    staffWithoutTimes,
  };
}

/** One staff member's slots over the same 14 days, for seeding the picker. */
export async function staffSlots(
  tx: Tx,
  tenantId: string,
  serviceId: string,
  staffId: string,
  now: Date,
  options: { excludeBookingId?: string } = {},
): Promise<PickerSlot[]> {
  const [tenant] = await tx
    .select({ timezone: tenants.timezone })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!tenant) return [];
  const days = stripDays(now, tenant.timezone);
  const from = days[0]!.iso;
  const query = await loadSlotQuery(
    tx,
    tenantId,
    { serviceId, staffId, from, to: addDays(from, STRIP_DAYS - 1) },
    now,
    options,
  );
  return query
    ? computeSlots(query).map((s) => ({
        start: s.start.toISOString(),
        staffId: s.staffId,
        staffName: s.staffName,
      }))
    : [];
}
