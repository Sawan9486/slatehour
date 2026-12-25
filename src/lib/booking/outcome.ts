// Completed or no-show, from the dashboard (ARCHITECTURE setBookingStatus; PRD F13.4). Inside the
// tenant's withTenant transaction after requireRole. Only a confirmed booking whose start has
// passed can be marked, once: a mistake is put right in the booking's record later, not by
// flipping the status back and forth. A no-show keeps a paid deposit (`forfeited`, DEMO_DATA
// section 4); a deposit never taken stays as it was.

import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookingEvents, bookings } from "@/lib/db/schema";
import type { DepositStatus } from "@/lib/db/values";

export type Outcome = "completed" | "no_show";

export type OutcomeResult =
  | { ok: true; bookingId: string; depositStatus: DepositStatus }
  | { ok: false; code: "NOT_FOUND" | "NOT_ACTIVE" | "NOT_STARTED" };

/** The deposit after the outcome. Pure. */
export function depositAfterOutcome(depositStatus: DepositStatus, outcome: Outcome): DepositStatus {
  return outcome === "no_show" && depositStatus === "paid" ? "forfeited" : depositStatus;
}

export async function markOutcome(
  tx: Tx,
  input: {
    bookingId: string;
    outcome: Outcome;
    actor: "owner" | "staff";
    now: Date;
    /** Staff may mark only their own bookings; anyone else's reads as NOT_FOUND. */
    onlyStaffId?: string | null;
  },
): Promise<OutcomeResult> {
  const [b] = await tx
    .select({
      id: bookings.id,
      tenantId: bookings.tenantId,
      staffId: bookings.staffId,
      status: bookings.status,
      startAt: bookings.startAt,
      depositStatus: bookings.depositStatus,
    })
    .from(bookings)
    .where(eq(bookings.id, input.bookingId))
    .for("update");
  if (!b || (input.onlyStaffId !== undefined && b.staffId !== input.onlyStaffId)) {
    return { ok: false, code: "NOT_FOUND" };
  }
  if (b.status !== "confirmed") return { ok: false, code: "NOT_ACTIVE" };
  if (input.now.getTime() < b.startAt.getTime()) return { ok: false, code: "NOT_STARTED" };
  const before = b.depositStatus as DepositStatus;
  const depositStatus = depositAfterOutcome(before, input.outcome);
  await tx
    .update(bookings)
    .set({ status: input.outcome, depositStatus, updatedAt: input.now })
    .where(eq(bookings.id, b.id));
  await tx.insert(bookingEvents).values({
    tenantId: b.tenantId,
    bookingId: b.id,
    type: input.outcome,
    actor: input.actor,
    data: depositStatus === before ? {} : { depositStatus },
    createdAt: input.now,
  });
  return { ok: true, bookingId: b.id, depositStatus };
}
