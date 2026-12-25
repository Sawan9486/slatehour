// Services and staff (PRD F3), read and written inside withTenant. Owner-only writes: the actions
// check the role first. Bookings keep their own price, deposit and buffers, so editing a service
// never changes a booking already made.

import { and, asc, count, eq, inArray, ne, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { services, staff, staffServices, tenants } from "@/lib/db/schema";
import type { ServiceInput, StaffInput } from "./forms";
import { canAddActiveStaff, limitsFor } from "./plans";

export type ServiceListItem = {
  id: string;
  name: string;
  category: string;
  durationMin: number;
  priceCents: number;
  depositCents: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  active: boolean;
  sortOrder: number;
  description: string;
  /** Active staff who offer it. None hides it from the booking page (F3.5). */
  staffNames: string[];
};

export async function listServices(tx: Tx): Promise<ServiceListItem[]> {
  const rows = await tx
    .select()
    .from(services)
    .orderBy(asc(services.sortOrder), asc(services.name));
  const links = await tx
    .select({ serviceId: staffServices.serviceId, name: staff.displayName })
    .from(staffServices)
    .innerJoin(staff, eq(staff.id, staffServices.staffId))
    .where(eq(staff.active, true))
    .orderBy(asc(staff.sortOrder), asc(staff.displayName));
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    durationMin: s.durationMin,
    priceCents: s.priceCents,
    depositCents: s.depositCents,
    bufferBeforeMin: s.bufferBeforeMin,
    bufferAfterMin: s.bufferAfterMin,
    active: s.active,
    sortOrder: s.sortOrder,
    description: s.description,
    staffNames: links.filter((l) => l.serviceId === s.id).map((l) => l.name),
  }));
}

/** Creates or updates a service; null when the ID isn't this business's. */
export async function saveService(
  tx: Tx,
  input: {
    tenantId: string;
    id: string | null;
    value: ServiceInput;
    /** False on a plan without deposits: a deposit saved before stays, unused, for an upgrade. */
    depositsAllowed?: boolean;
  },
): Promise<string | null> {
  if (input.id) {
    const value =
      input.depositsAllowed === false
        ? {
            ...input.value,
            // Never above a lowered price (the table's own check).
            depositCents: sql`least(${services.depositCents}, ${input.value.priceCents}::int)`,
          }
        : input.value;
    const [row] = await tx
      .update(services)
      .set(value)
      .where(eq(services.id, input.id))
      .returning({ id: services.id });
    return row?.id ?? null;
  }
  const [row] = await tx
    .insert(services)
    .values({ tenantId: input.tenantId, ...input.value })
    .returning({ id: services.id });
  return row!.id;
}

export type StaffListItem = {
  id: string;
  displayName: string;
  credentials: string | null;
  bio: string;
  initials: string;
  active: boolean;
  sortOrder: number;
  serviceIds: string[];
};

export async function listStaff(tx: Tx): Promise<StaffListItem[]> {
  const rows = await tx.select().from(staff).orderBy(asc(staff.sortOrder), asc(staff.displayName));
  const links = await tx.select().from(staffServices);
  return rows.map((p) => ({
    id: p.id,
    displayName: p.displayName,
    credentials: p.credentials,
    bio: p.bio,
    initials: p.initials,
    active: p.active,
    sortOrder: p.sortOrder,
    serviceIds: links.filter((l) => l.staffId === p.id).map((l) => l.serviceId),
  }));
}

export type SaveStaffResult =
  | { ok: true; id: string }
  | { ok: false; code: "NOT_FOUND" }
  | { ok: false; code: "PLAN_LIMIT"; limit: number };

/**
 * Creates or updates a staff member and their services. An active person counts against the plan
 * (F22): saves for one business take turns, so two at once can't both take the last place.
 */
export async function saveStaff(
  tx: Tx,
  input: { tenantId: string; id: string | null; value: StaffInput },
): Promise<SaveStaffResult> {
  // The app role can't lock the tenant row (it only reads tenants), so a transaction-scoped
  // advisory lock per tenant does the same job: staff saves for one business take turns.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`staff-limit:${input.tenantId}`}, 0))`,
  );
  const [tenant] = await tx
    .select({ plan: tenants.plan })
    .from(tenants)
    .where(eq(tenants.id, input.tenantId));
  if (!tenant) return { ok: false, code: "NOT_FOUND" };

  let wasActive = false;
  if (input.id) {
    const [current] = await tx
      .select({ active: staff.active })
      .from(staff)
      .where(eq(staff.id, input.id));
    if (!current) return { ok: false, code: "NOT_FOUND" };
    wasActive = current.active;
  }
  if (input.value.active && !wasActive) {
    const [others] = await tx
      .select({ n: count() })
      .from(staff)
      .where(and(eq(staff.active, true), input.id ? ne(staff.id, input.id) : undefined));
    if (!canAddActiveStaff(tenant.plan, others?.n ?? 0)) {
      return { ok: false, code: "PLAN_LIMIT", limit: limitsFor(tenant.plan).staff };
    }
  }

  // Services must be this business's: RLS hides anyone else's, so a foreign ID simply isn't found.
  const ids = input.value.serviceIds;
  if (ids.length > 0) {
    const known = await tx
      .select({ id: services.id })
      .from(services)
      .where(inArray(services.id, ids));
    if (known.length !== ids.length) return { ok: false, code: "NOT_FOUND" };
  }

  const { displayName, credentials, bio, initials, active, sortOrder } = input.value;
  const fields = { displayName, credentials, bio, initials, active, sortOrder };
  let id = input.id;
  if (id) {
    await tx.update(staff).set(fields).where(eq(staff.id, id));
  } else {
    const [row] = await tx
      .insert(staff)
      .values({ tenantId: input.tenantId, ...fields })
      .returning({ id: staff.id });
    id = row!.id;
  }
  await tx.delete(staffServices).where(eq(staffServices.staffId, id));
  if (ids.length > 0) {
    await tx
      .insert(staffServices)
      .values(ids.map((serviceId) => ({ tenantId: input.tenantId, staffId: id!, serviceId })));
  }
  return { ok: true, id };
}

/** Active staff, for the plan line and the add button. */
export async function activeStaffCount(tx: Tx): Promise<number> {
  const [r] = await tx.select({ n: count() }).from(staff).where(eq(staff.active, true));
  return r?.n ?? 0;
}
