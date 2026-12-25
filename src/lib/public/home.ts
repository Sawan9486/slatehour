// What a booking home shows, read inside withTenant (row security applies): active services that
// at least one active staff member does (PRD F3.4, F3.5), active staff, opening hours from their
// working hours, and the tenant's policy settings.

import { and, asc, eq, inArray } from "drizzle-orm";
import { billingStanding, depositOn } from "@/lib/billing/standing";
import type { Tx } from "@/lib/db";
import { services, staff, staffServices, tenants, workingHours } from "@/lib/db/schema";
import { openingHours, type OpeningDay } from "./hours";

export type HomeService = {
  id: string;
  name: string;
  description: string;
  category: string;
  durationMin: number;
  priceCents: number;
  depositCents: number;
};

export type HomeStaff = {
  id: string;
  name: string;
  credentials: string | null;
  bio: string;
  initials: string;
};

export type BookingHome = {
  cancellationWindowHours: number;
  services: HomeService[];
  staff: HomeStaff[];
  hours: OpeningDay[];
  /** Unpaid for 7 days: services and prices show, but nothing can be booked (F16.10). */
  paused: boolean;
};

export async function loadBookingHome(
  tx: Tx,
  tenantId: string,
  now: Date,
): Promise<BookingHome | null> {
  const [tenant] = await tx
    .select({ cancellationWindowHours: tenants.cancellationWindowHours })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!tenant) return null;
  const standing = await billingStanding(tx, tenantId, now);

  const people = await tx
    .select({
      id: staff.id,
      name: staff.displayName,
      credentials: staff.credentials,
      bio: staff.bio,
      initials: staff.initials,
    })
    .from(staff)
    .where(eq(staff.active, true))
    .orderBy(asc(staff.sortOrder), asc(staff.id));
  const ids = people.map((p) => p.id);

  const offered =
    ids.length === 0
      ? []
      : await tx
          .selectDistinct({ serviceId: staffServices.serviceId })
          .from(staffServices)
          .where(inArray(staffServices.staffId, ids));
  const offeredIds = offered.map((o) => o.serviceId);

  const list =
    offeredIds.length === 0
      ? []
      : await tx
          .select({
            id: services.id,
            name: services.name,
            description: services.description,
            category: services.category,
            durationMin: services.durationMin,
            priceCents: services.priceCents,
            depositCents: services.depositCents,
          })
          .from(services)
          .where(and(eq(services.active, true), inArray(services.id, offeredIds)))
          .orderBy(asc(services.sortOrder), asc(services.name));

  const hourRows =
    ids.length === 0
      ? []
      : await tx
          .select({
            weekday: workingHours.weekday,
            start: workingHours.startLocal,
            end: workingHours.endLocal,
          })
          .from(workingHours)
          .where(inArray(workingHours.staffId, ids));

  return {
    cancellationWindowHours: tenant.cancellationWindowHours,
    services: list.map((s) => ({ ...s, depositCents: depositOn(standing, s.depositCents) })),
    staff: people,
    hours: openingHours(hourRows),
    paused: standing.paused,
  };
}

/** Services in category order of first appearance, for the price board. */
export function byCategory(list: readonly HomeService[]): Array<{
  category: string;
  services: HomeService[];
}> {
  const groups = new Map<string, HomeService[]>();
  for (const s of list) {
    const group = groups.get(s.category);
    if (group) group.push(s);
    else groups.set(s.category, [s]);
  }
  return [...groups].map(([category, services]) => ({ category, services }));
}
