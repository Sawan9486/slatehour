// Reschedule and cancel from the manage link (PRD F8.4, F8.5), inside the tenant's withTenant
// transaction. The booking is found by its token's hash (row security keeps the lookup to the
// tenant in the path) and locked, so two tabs can't both act on it.
//
// Reschedule keeps the booking ID, price, deposit, buffers, duration and manage token; it moves
// the time (and person, if the client chose another), raises ics_sequence and clears the
// reminder flag. Cancel sets canceled, frees the time, and raises ics_sequence so the CANCEL
// supersedes the last REQUEST. A paid deposit becomes refund_due; the caller asks Razorpay for the refund after the commit
// (lib/payments/deposits.ts refundDeposit).

import { and, eq, lt, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookingEvents, bookings, tenants } from "@/lib/db/schema";
import type { BookingStatus, DepositStatus } from "@/lib/db/values";
import { addMinutes } from "@/lib/dates";
import { freshAlternatives, slotIsOpen, staffForAnyone, type SlotAsk } from "@/lib/slots/recheck";
import type { Alternative } from "./alternatives";
import { isExclusionViolation } from "./create";
import { selfService, type SelfService } from "./policy";

export const TOKEN_DAYS_AFTER = 30;

export type ManageChecks = {
  slotIsOpen: (tx: Tx, ask: SlotAsk) => Promise<boolean>;
  freshAlternatives: (tx: Tx, ask: SlotAsk) => Promise<Alternative[]>;
  staffForAnyone: (tx: Tx, ask: Omit<SlotAsk, "staffId">) => Promise<string | null>;
};

const DATABASE_CHECKS: ManageChecks = { slotIsOpen, freshAlternatives, staffForAnyone };

type Locked = {
  id: string;
  tenantId: string;
  serviceId: string;
  staffId: string;
  status: BookingStatus;
  startAt: Date;
  endAt: Date;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  depositStatus: DepositStatus;
  windowHours: number;
};

/** The booking for this token, locked for update; null if none, or the link has run out. */
async function lockByToken(tx: Tx, tokenHash: Buffer, now: Date): Promise<Locked | null> {
  const [row] = await tx
    .select({
      id: bookings.id,
      tenantId: bookings.tenantId,
      serviceId: bookings.serviceId,
      staffId: bookings.staffId,
      status: bookings.status,
      startAt: bookings.startAt,
      endAt: bookings.endAt,
      bufferBeforeMin: bookings.bufferBeforeMin,
      bufferAfterMin: bookings.bufferAfterMin,
      depositStatus: bookings.depositStatus,
      windowHours: tenants.cancellationWindowHours,
    })
    .from(bookings)
    .innerJoin(tenants, eq(tenants.id, bookings.tenantId))
    .where(eq(bookings.manageTokenHash, tokenHash))
    .for("update", { of: bookings });
  if (!row) return null;
  if (now.getTime() > row.endAt.getTime() + TOKEN_DAYS_AFTER * 86_400_000) return null;
  return {
    ...row,
    status: row.status as BookingStatus,
    depositStatus: row.depositStatus as DepositStatus,
  };
}

type Refusal = Extract<SelfService, { allowed: false }>["reason"];

export type RescheduleResult =
  | { ok: true; bookingId: string; previousStart: Date }
  | { ok: false; code: "NOT_FOUND" }
  | { ok: false; code: "NOT_ALLOWED"; reason: Refusal }
  | { ok: false; code: "SAME_TIME" }
  | { ok: false; code: "SLOT_TAKEN"; alternatives: Alternative[] };

export async function rescheduleByToken(
  tx: Tx,
  input: { tokenHash: Buffer; staffChoice: string; start: Date; now: Date },
  checks: ManageChecks = DATABASE_CHECKS,
): Promise<RescheduleResult> {
  const b = await lockByToken(tx, input.tokenHash, input.now);
  if (!b) return { ok: false, code: "NOT_FOUND" };
  const policy = selfService(b, b.windowHours, input.now);
  if (!policy.allowed) return { ok: false, code: "NOT_ALLOWED", reason: policy.reason };

  const ask = {
    tenantId: b.tenantId,
    serviceId: b.serviceId,
    start: input.start,
    now: input.now,
    excludeBookingId: b.id,
  };
  const taken = async (): Promise<RescheduleResult> => ({
    ok: false,
    code: "SLOT_TAKEN",
    alternatives: await checks.freshAlternatives(tx, { ...ask, staffId: input.staffChoice }),
  });
  const staffId =
    input.staffChoice === "any" ? await checks.staffForAnyone(tx, ask) : input.staffChoice;
  if (!staffId) return taken();
  if (staffId === b.staffId && input.start.getTime() === b.startAt.getTime()) {
    return { ok: false, code: "SAME_TIME" };
  }
  if (!(await checks.slotIsOpen(tx, { ...ask, staffId }))) return taken();

  // Holds that ran out don't hold the new time either (as in createBooking).
  await tx
    .update(bookings)
    .set({ status: "expired", holdExpiresAt: null, updatedAt: input.now })
    .where(
      and(
        eq(bookings.staffId, staffId),
        eq(bookings.status, "pending_payment"),
        lt(bookings.holdExpiresAt, input.now),
      ),
    );

  const durationMin = Math.round((b.endAt.getTime() - b.startAt.getTime()) / 60_000);
  const end = addMinutes(input.start, durationMin);
  await tx.execute(sql`savepoint reschedule_booking`);
  try {
    await tx
      .update(bookings)
      .set({
        staffId,
        startAt: input.start,
        endAt: end,
        blockStartAt: addMinutes(input.start, -b.bufferBeforeMin),
        blockEndAt: addMinutes(end, b.bufferAfterMin),
        icsSequence: sql`${bookings.icsSequence} + 1`,
        reminderSentAt: null,
        updatedAt: input.now,
      })
      .where(eq(bookings.id, b.id));
    await tx.insert(bookingEvents).values({
      tenantId: b.tenantId,
      bookingId: b.id,
      type: "rescheduled",
      actor: "client",
      data: {
        from: b.startAt.toISOString(),
        to: input.start.toISOString(),
        ...(staffId === b.staffId ? {} : { staffFrom: b.staffId, staffTo: staffId }),
      },
      createdAt: input.now,
    });
    await tx.execute(sql`release savepoint reschedule_booking`);
  } catch (error) {
    await tx.execute(sql`rollback to savepoint reschedule_booking`);
    if (isExclusionViolation(error)) return taken();
    throw error;
  }
  return { ok: true, bookingId: b.id, previousStart: b.startAt };
}

export type CancelResult =
  | { ok: true; bookingId: string; refundDue: boolean }
  | { ok: false; code: "NOT_FOUND" }
  | { ok: false; code: "NOT_ALLOWED"; reason: Refusal };

export async function cancelByToken(
  tx: Tx,
  input: { tokenHash: Buffer; now: Date },
): Promise<CancelResult> {
  const b = await lockByToken(tx, input.tokenHash, input.now);
  if (!b) return { ok: false, code: "NOT_FOUND" };
  const policy = selfService(b, b.windowHours, input.now);
  if (!policy.allowed) return { ok: false, code: "NOT_ALLOWED", reason: policy.reason };
  const depositStatus: DepositStatus = b.depositStatus === "paid" ? "refund_due" : b.depositStatus;
  await tx
    .update(bookings)
    .set({
      status: "canceled",
      canceledAt: input.now,
      canceledBy: "client",
      depositStatus,
      icsSequence: sql`${bookings.icsSequence} + 1`,
      updatedAt: input.now,
    })
    .where(eq(bookings.id, b.id));
  await tx.insert(bookingEvents).values({
    tenantId: b.tenantId,
    bookingId: b.id,
    type: "canceled",
    actor: "client",
    data: depositStatus === b.depositStatus ? {} : { depositStatus },
    createdAt: input.now,
  });
  return { ok: true, bookingId: b.id, refundDue: depositStatus === "refund_due" };
}
