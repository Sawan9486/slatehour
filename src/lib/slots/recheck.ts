// The two fresh reads createBooking makes inside its transaction (PRD F7.2, F6.5). Both go
// through the same loader and engine as the availability API, straight from the database: the
// API's 30-second cache is never consulted here.

import { eq } from "drizzle-orm";
import { computeSlots } from "@/lib/availability";
import { nearestOpen, type Alternative } from "@/lib/booking/alternatives";
import type { Tx } from "@/lib/db";
import { tenants } from "@/lib/db/schema";
import { addDays, localDateOf } from "@/lib/dates";
import { loadSlotQuery } from "./load";
import { MAX_RANGE_DAYS } from "./params";

async function zoneOf(tx: Tx, tenantId: string): Promise<string | null> {
  const [row] = await tx
    .select({ timezone: tenants.timezone })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  return row?.timezone ?? null;
}

export type SlotAsk = {
  tenantId: string;
  serviceId: string;
  /** A staff ID, or "any". */
  staffId: string;
  start: Date;
  now: Date;
  /** The booking being rescheduled: its current time doesn't count against it. */
  excludeBookingId?: string;
};

/** True when the engine, run now on the database, offers this start with this staff member. */
export async function slotIsOpen(tx: Tx, ask: SlotAsk): Promise<boolean> {
  const zone = await zoneOf(tx, ask.tenantId);
  if (!zone) return false;
  const day = localDateOf(ask.start, zone);
  const query = await loadSlotQuery(
    tx,
    ask.tenantId,
    { serviceId: ask.serviceId, staffId: ask.staffId, from: day, to: day },
    ask.now,
    { excludeBookingId: ask.excludeBookingId },
  );
  if (!query) return false;
  const t = ask.start.getTime();
  return computeSlots(query).some(
    (s) => s.start.getTime() === t && (ask.staffId === "any" || s.staffId === ask.staffId),
  );
}

/** Up to 3 open starts nearest the one asked for, for the same service and staff choice. */
export async function freshAlternatives(tx: Tx, ask: SlotAsk): Promise<Alternative[]> {
  const zone = await zoneOf(tx, ask.tenantId);
  if (!zone) return [];
  const today = localDateOf(ask.now, zone);
  const asked = localDateOf(ask.start, zone);
  // A few days either side of the asked day, never before today.
  const back = addDays(asked, -3);
  const from = back < today ? today : back;
  const to = addDays(from, MAX_RANGE_DAYS - 1);
  const query = await loadSlotQuery(
    tx,
    ask.tenantId,
    { serviceId: ask.serviceId, staffId: ask.staffId, from, to },
    ask.now,
    { excludeBookingId: ask.excludeBookingId },
  );
  return query ? nearestOpen(computeSlots(query), ask.start) : [];
}

/** Which staff member "anyone available" gives this start to, or null if nobody has it. */
export async function staffForAnyone(
  tx: Tx,
  ask: Omit<SlotAsk, "staffId">,
): Promise<string | null> {
  const zone = await zoneOf(tx, ask.tenantId);
  if (!zone) return null;
  const day = localDateOf(ask.start, zone);
  const query = await loadSlotQuery(
    tx,
    ask.tenantId,
    { serviceId: ask.serviceId, staffId: "any", from: day, to: day },
    ask.now,
    { excludeBookingId: ask.excludeBookingId },
  );
  const t = ask.start.getTime();
  return query ? (computeSlots(query).find((s) => s.start.getTime() === t)?.staffId ?? null) : null;
}
