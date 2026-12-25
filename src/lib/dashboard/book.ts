// A booking made in the dashboard (PRD F13.5, ARCHITECTURE createDashboardBooking), inside the
// tenant's withTenant transaction after requireRole. Same path as the public flow: find or add
// the client, then lib/booking/create.ts with a fresh manage token, so hours, breaks, time off,
// notice, the horizon and the exclusion constraint all decide exactly as they do for clients.
//
// A deposit service is booked confirmed with the deposit not taken: a booking made on the phone
// or at the desk has no checkout, and the business takes the deposit itself.

import { sql } from "drizzle-orm";
import type { Alternative } from "@/lib/booking/alternatives";
import { createBooking } from "@/lib/booking/create";
import { hashManageToken, newManageToken } from "@/lib/booking/tokens";
import type { Tx } from "@/lib/db";
import type { BookingStatus } from "@/lib/db/values";
import { clientFor } from "@/lib/public/book";
import type { Details, DetailsResult } from "@/lib/public/booking-form";

export type DashboardBookResult =
  | { ok: true; bookingId: string; status: BookingStatus }
  | { ok: false; code: "SLOT_TAKEN"; alternatives: Alternative[] }
  | {
      ok: false;
      code: "NOT_FOUND" | "STAFF_INACTIVE" | "SERVICE_INACTIVE" | "STAFF_DOESNT_DO_SERVICE";
    };

export async function bookFromDashboard(
  tx: Tx,
  input: {
    tenantId: string;
    serviceId: string;
    staffId: string;
    start: Date;
    details: Details;
    now: Date;
    pepper: string;
    actor: "owner" | "staff";
  },
): Promise<DashboardBookResult> {
  // A savepoint, so a refused booking leaves no new client record behind.
  await tx.execute(sql`savepoint dashboard_book`);
  const client = await clientFor(tx, input.tenantId, input.details);
  const result = await createBooking(tx, {
    tenantId: input.tenantId,
    serviceId: input.serviceId,
    staffId: input.staffId,
    clientId: client.id,
    start: input.start,
    now: input.now,
    source: "dashboard",
    actor: input.actor,
    manageTokenHash: hashManageToken(newManageToken(), input.pepper),
    clientNote: input.details.note,
    status: { kind: "deposit_not_taken" },
  });
  if (result.ok) {
    await tx.execute(sql`release savepoint dashboard_book`);
    return result;
  }
  await tx.execute(sql`rollback to savepoint dashboard_book`);
  if (result.code === "SLOT_TAKEN") return result;
  return { ok: false, code: result.code === "DEPOSIT_MISMATCH" ? "NOT_FOUND" : result.code };
}

/** The public form's checks, worded for the person at the desk ("the client's first name"). */
export function forStaff(result: DetailsResult): DetailsResult {
  if (result.ok) return result;
  const fieldErrors = Object.fromEntries(
    Object.entries(result.fieldErrors).map(([k, v]) => [
      k,
      v?.replace("Enter your ", "Enter the client's ").replace("Keep your ", "Keep the client's "),
    ]),
  );
  return { ok: false, fieldErrors };
}
