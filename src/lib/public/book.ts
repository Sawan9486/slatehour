// A booking from the public flow, inside the tenant's withTenant transaction: resolve "anyone
// available" to a person, find or add the client, create the booking with a fresh manage token.
// Everything about the booking (price, deposit, duration, status) comes from the database via
// createBooking; the caller passes only the client's choices.

import { and, eq, sql } from "drizzle-orm";
import { billingStanding } from "@/lib/billing/standing";
import type { Alternative } from "@/lib/booking/alternatives";
import { createBooking } from "@/lib/booking/create";
import { newPublicBookingStatus } from "@/lib/booking/deposit";
import { hashManageToken, newManageToken } from "@/lib/booking/tokens";
import type { Tx } from "@/lib/db";
import { clients } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/values";
import { freshAlternatives, staffForAnyone } from "@/lib/slots/recheck";
import type { Details, SlotChoice } from "./booking-form";

export type PublicBookResult =
  | { ok: true; bookingId: string; token: string; status: BookingStatus }
  | { ok: false; code: "SLOT_TAKEN"; alternatives: Alternative[] }
  | { ok: false; code: "NOT_FOUND" }
  /** The plan has been unpaid for 7 days (F16.10). */
  | { ok: false; code: "PAUSED" };

/**
 * The client for this email, added if new. An existing client's name and phone are left as they
 * are: anyone can type any email, so a booking form must not rewrite someone's record.
 */
export async function clientFor(tx: Tx, tenantId: string, d: Details): Promise<{ id: string }> {
  const [added] = await tx
    .insert(clients)
    .values({
      tenantId,
      email: d.email,
      firstName: d.firstName,
      lastName: d.lastName,
      phone: d.phone,
    })
    .onConflictDoNothing({ target: [clients.tenantId, clients.email] })
    .returning({ id: clients.id });
  if (added) return { id: added.id };
  const [found] = await tx
    .select({ id: clients.id })
    .from(clients)
    .where(and(eq(clients.tenantId, tenantId), sql`${clients.email} = ${d.email}`));
  return { id: found!.id };
}

export async function bookPublic(
  tx: Tx,
  input: {
    tenantId: string;
    slot: SlotChoice;
    details: Details;
    now: Date;
    pepper: string;
    /** Razorpay is configured: a deposit service holds the slot for payment (deposit.ts). */
    depositsOnline?: boolean;
  },
): Promise<PublicBookResult> {
  const { tenantId, slot, now } = input;
  if ((await billingStanding(tx, tenantId, now)).paused) return { ok: false, code: "PAUSED" };
  const ask = { tenantId, serviceId: slot.serviceId, start: slot.start, now };
  let staffId = slot.staffId;
  if (staffId === "any") {
    const person = await staffForAnyone(tx, ask);
    if (!person) {
      return {
        ok: false,
        code: "SLOT_TAKEN",
        alternatives: await freshAlternatives(tx, { ...ask, staffId: "any" }),
      };
    }
    staffId = person;
  }

  // A savepoint, so a refused booking leaves no new client record behind (the app role may
  // not delete clients).
  await tx.execute(sql`savepoint public_book`);
  const client = await clientFor(tx, tenantId, input.details);
  const token = newManageToken();
  const result = await createBooking(tx, {
    tenantId,
    serviceId: slot.serviceId,
    staffId,
    staffChoice: slot.staffId,
    clientId: client.id,
    start: slot.start,
    now,
    source: "public",
    actor: "client",
    manageTokenHash: hashManageToken(token, input.pepper),
    clientTimezone: slot.tz ?? null,
    clientNote: input.details.note,
    status: newPublicBookingStatus(input.depositsOnline ?? false),
  });
  if (result.ok) {
    await tx.execute(sql`release savepoint public_book`);
    return { ok: true, bookingId: result.bookingId, token, status: result.status };
  }
  await tx.execute(sql`rollback to savepoint public_book`);
  if (result.code === "SLOT_TAKEN") return result;
  // Archived staff, a service nobody does, an inactive service: the page is out of date.
  return { ok: false, code: "NOT_FOUND" };
}
