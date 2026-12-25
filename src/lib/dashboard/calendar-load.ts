// Everything a calendar page needs, read inside withTenant: the view (day or week), the staff and
// services for the new-booking form. Staff see their own column only (PRD F12.3).

import { and, asc, eq } from "drizzle-orm";
import type { Access } from "@/lib/auth/require-role";
import type { Tx } from "@/lib/db";
import { services, staff, staffServices } from "@/lib/db/schema";
import { addDays, localDateOf, localMinutesOf, type LocalDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { buildDay, loadDay, type Day } from "./day";
import { dayView, mondayOf, weekView, withStaffColors, type CalView } from "./calendar";
import type { TenantFacts } from "./queries";
import { staffColors } from "./staff-colors";

/** A staff ID that matches nothing, for a staff login without a staff record. */
const NOBODY = "00000000-0000-0000-0000-000000000000";

export type CalendarData = {
  view: CalView;
  /** Days covered, Monday first in week view. */
  dates: LocalDate[];
  today: LocalDate;
  nowMin: number;
  staff: { id: string; name: string }[];
  services: { id: string; name: string; detail: string; staffIds: string[] }[];
  /** The week's chosen person (owner), or the staff member themselves. */
  staffFilter: string | null;
};

export function ownStaff(access: Pick<Access, "role" | "staffId">): string | null {
  return access.role === "owner" ? null : (access.staffId ?? NOBODY);
}

export async function loadCalendar(
  tx: Tx,
  input: {
    access: Pick<Access, "role" | "staffId">;
    tenant: TenantFacts;
    date: LocalDate;
    kind: "day" | "week";
    /**
     * Owner's week view: one person's ID, "all" for everyone, or null for the default: the owner's
     * own column if they have one, else the first person. Seven days of everyone is an overview.
     */
    staffId: string | "all" | null;
    now: Date;
  },
): Promise<CalendarData> {
  const zone = input.tenant.timezone;
  const own = ownStaff(input.access);
  const today = localDateOf(input.now, zone);

  const people = await tx
    .select({ id: staff.id, name: staff.displayName })
    .from(staff)
    .where(and(eq(staff.active, true), own ? eq(staff.id, own) : undefined))
    .orderBy(asc(staff.sortOrder), asc(staff.displayName));
  // Everyone counts, not just who is shown, so a colour is the same on every screen and login.
  const colors = staffColors(
    await tx
      .select({ id: staff.id, createdAt: staff.createdAt, sortOrder: staff.sortOrder })
      .from(staff),
  );
  const ownerPick = (): string | null => {
    if (input.staffId === "all") return null;
    if (input.staffId && people.some((p) => p.id === input.staffId)) return input.staffId;
    const self = input.access.staffId;
    return people.find((p) => p.id === self)?.id ?? people[0]?.id ?? null;
  };
  const filter = own ?? (input.kind === "week" ? ownerPick() : null);

  const offered = await tx
    .select({
      id: services.id,
      name: services.name,
      durationMin: services.durationMin,
      priceCents: services.priceCents,
      staffId: staffServices.staffId,
    })
    .from(services)
    .innerJoin(staffServices, eq(staffServices.serviceId, services.id))
    .where(eq(services.active, true))
    .orderBy(asc(services.sortOrder), asc(services.name));
  const byService = new Map<string, CalendarData["services"][number]>();
  for (const s of offered) {
    const entry = byService.get(s.id) ?? {
      id: s.id,
      name: s.name,
      detail: `${s.durationMin} min, ${formatCents(s.priceCents)}`,
      staffIds: [],
    };
    entry.staffIds.push(s.staffId);
    byService.set(s.id, entry);
  }

  const dayOf = async (date: LocalDate): Promise<Day> =>
    buildDay(
      await loadDay(tx, {
        date,
        zone,
        now: input.now,
        staffId: input.kind === "week" ? filter : own,
      }),
    );

  let view: CalView;
  let dates: LocalDate[];
  if (input.kind === "day") {
    dates = [input.date];
    view = dayView(await dayOf(input.date), zone, input.now, today);
  } else {
    const monday = mondayOf(input.date);
    dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    const days: Day[] = [];
    for (const d of dates) days.push(await dayOf(d));
    view = weekView(days, zone, input.now, today, filter);
  }

  return {
    view: withStaffColors(view, colors),
    dates,
    today,
    nowMin: localMinutesOf(input.now, zone),
    staff: people,
    services: [...byService.values()],
    staffFilter: filter,
  };
}
