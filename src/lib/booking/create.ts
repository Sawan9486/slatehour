// The only way bookings are written. Split in two so the same rules serve one booking
// (public flow, dashboard) and many (the seed, and later the nightly reset against a
// remote database):
//
//   planBooking   pure: checks the staff member does the service, copies price, deposit and
//                 buffers from the service, computes the blocked time and sets the status.
//   insertBookings writes planned rows in batches inside a withTenant transaction.
//   createBooking one booking: loads the service and the staff member (refused if archived),
//                 expires stale holds for that staff member, plans, inserts, and turns an
//                 exclusion violation into SLOT_TAKEN.
//
// Before the insert, createBooking re-runs availability for the slot from the database (never
// the API's 30-second cache); when the time is gone, by that check or by the exclusion
// constraint, it reads up to 3 nearest open times afresh. Emails are sent by the caller.

import { and, eq, lt, sql } from "drizzle-orm";
import { billingStanding, depositOn } from "@/lib/billing/standing";
import type { Tx } from "@/lib/db";
import { bookingEvents, bookings, services, staff, staffServices } from "@/lib/db/schema";
import type { Actor, BookingSource, BookingStatus, DepositStatus } from "@/lib/db/values";
import { addMinutes } from "@/lib/dates";
import { freshAlternatives, slotIsOpen, type SlotAsk } from "@/lib/slots/recheck";
import type { Alternative } from "./alternatives";

export const HOLD_MINUTES = 30; // PRD F9.1

export type ServiceSnapshot = {
  id: string;
  durationMin: number;
  priceCents: number;
  depositCents: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  active: boolean;
};

/**
 * "new": what a client or the dashboard gets now (deposit: pending_payment with a 30-minute hold;
 * no deposit: confirmed). A fixed status is for the seed and imports, whose bookings already
 * have a history; their deposit status must then agree with the status.
 */
export type StatusChoice =
  | { kind: "new" }
  | {
      kind: "fixed";
      status: Exclude<BookingStatus, "pending_payment">;
      depositStatus: DepositStatus;
      canceled?: { at: Date; by: Actor };
    }
  | { kind: "hold"; holdExpiresAt: Date }
  /**
   * Without online deposits (deposit.ts): confirmed now, the deposit still owed and never marked paid.
   * Without a deposit it is the same as "new".
   */
  | { kind: "deposit_not_taken" };

export type PlanInput = {
  id?: string;
  tenantId: string;
  service: ServiceSnapshot;
  staffId: string;
  /** IDs of the services this staff member does (staff_services). */
  staffServiceIds: ReadonlySet<string>;
  clientId: string;
  start: Date;
  status: StatusChoice;
  now: Date;
  source: BookingSource;
  manageTokenHash: Buffer;
  clientTimezone?: string | null;
  clientNote?: string | null;
  createdAt?: Date;
};

export type NewBookingRow = typeof bookings.$inferInsert;

export type PlanProblem = "SERVICE_INACTIVE" | "STAFF_DOESNT_DO_SERVICE" | "DEPOSIT_MISMATCH";
export type PlanResult = { ok: true; row: NewBookingRow } | { ok: false; code: PlanProblem };

/** Deposit statuses that fit each fixed status, for a service with a deposit. */
const DEPOSIT_FOR: Record<Exclude<BookingStatus, "pending_payment">, readonly DepositStatus[]> = {
  confirmed: ["paid"],
  completed: ["paid"],
  no_show: ["forfeited", "paid"],
  canceled: ["refund_due", "refunded", "forfeited", "pending"],
  expired: ["pending", "refund_due", "refunded"],
};

export function planBooking(input: PlanInput): PlanResult {
  const { service } = input;
  if (!service.active) return { ok: false, code: "SERVICE_INACTIVE" };
  if (!input.staffServiceIds.has(service.id)) return { ok: false, code: "STAFF_DOESNT_DO_SERVICE" };

  const hasDeposit = service.depositCents > 0;
  let status: BookingStatus;
  let depositStatus: DepositStatus;
  let holdExpiresAt: Date | null = null;
  let canceledAt: Date | null = null;
  let canceledBy: Actor | null = null;

  const choice = input.status;
  if (choice.kind === "deposit_not_taken") {
    status = "confirmed";
    depositStatus = hasDeposit ? "pending" : "none";
  } else if (choice.kind === "new") {
    status = hasDeposit ? "pending_payment" : "confirmed";
    depositStatus = hasDeposit ? "pending" : "none";
    if (hasDeposit) holdExpiresAt = addMinutes(input.now, HOLD_MINUTES);
  } else if (choice.kind === "hold") {
    if (!hasDeposit) return { ok: false, code: "DEPOSIT_MISMATCH" };
    status = "pending_payment";
    depositStatus = "pending";
    holdExpiresAt = choice.holdExpiresAt;
  } else {
    status = choice.status;
    depositStatus = choice.depositStatus;
    if (!hasDeposit && depositStatus !== "none") return { ok: false, code: "DEPOSIT_MISMATCH" };
    if (hasDeposit && !DEPOSIT_FOR[status].includes(depositStatus)) {
      return { ok: false, code: "DEPOSIT_MISMATCH" };
    }
    if (status === "canceled") {
      canceledAt = choice.canceled?.at ?? input.now;
      canceledBy = choice.canceled?.by ?? "system";
    }
  }

  const end = addMinutes(input.start, service.durationMin);
  const createdAt = input.createdAt ?? input.now;
  return {
    ok: true,
    row: {
      ...(input.id ? { id: input.id } : {}),
      tenantId: input.tenantId,
      serviceId: service.id,
      staffId: input.staffId,
      clientId: input.clientId,
      startAt: input.start,
      endAt: end,
      bufferBeforeMin: service.bufferBeforeMin,
      bufferAfterMin: service.bufferAfterMin,
      blockStartAt: addMinutes(input.start, -service.bufferBeforeMin),
      blockEndAt: addMinutes(end, service.bufferAfterMin),
      status,
      priceCents: service.priceCents,
      depositCents: service.depositCents,
      depositStatus,
      holdExpiresAt,
      manageTokenHash: input.manageTokenHash,
      clientTimezone: input.clientTimezone ?? null,
      clientNote: input.clientNote ?? null,
      source: input.source,
      canceledAt,
      canceledBy,
      createdAt,
      updatedAt: canceledAt && canceledAt > createdAt ? canceledAt : createdAt,
    },
  };
}

export type NewBookingEvent = typeof bookingEvents.$inferInsert;

/** Inserts planned rows (and their events) in chunks. Runs inside withTenant. */
export async function insertBookings(
  tx: Tx,
  rows: readonly NewBookingRow[],
  events: readonly NewBookingEvent[] = [],
  chunkSize = 500,
): Promise<void> {
  for (let i = 0; i < rows.length; i += chunkSize) {
    await tx.insert(bookings).values(rows.slice(i, i + chunkSize));
  }
  for (let i = 0; i < events.length; i += chunkSize) {
    await tx.insert(bookingEvents).values(events.slice(i, i + chunkSize));
  }
}

/** True for Postgres' exclusion-violation error (23P01), however Drizzle wraps it. */
export function isExclusionViolation(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e && depth < 4; depth += 1) {
    if (typeof e === "object" && "code" in e && (e as { code: unknown }).code === "23P01") {
      return true;
    }
    e = typeof e === "object" && "cause" in e ? (e as { cause: unknown }).cause : undefined;
  }
  return false;
}

export type CreateInput = {
  tenantId: string;
  serviceId: string;
  staffId: string;
  clientId: string;
  start: Date;
  now: Date;
  source: BookingSource;
  manageTokenHash: Buffer;
  actor: Actor;
  clientTimezone?: string | null;
  clientNote?: string | null;
  /** The staff choice the client made ("any" or the staff ID), for the alternatives. */
  staffChoice?: string;
  /** Default "new"; the public flow passes what deposit.ts decides. */
  status?: Extract<StatusChoice, { kind: "new" } | { kind: "deposit_not_taken" }>;
};

export type CreateResult =
  | { ok: true; bookingId: string; status: BookingStatus }
  | { ok: false; code: "SLOT_TAKEN"; alternatives: Alternative[] }
  | { ok: false; code: "NOT_FOUND" | "STAFF_INACTIVE" | PlanProblem };

/** The fresh database reads createBooking makes; replaceable in unit tests. */
export type SlotChecks = {
  slotIsOpen: (tx: Tx, ask: SlotAsk) => Promise<boolean>;
  freshAlternatives: (tx: Tx, ask: SlotAsk) => Promise<Alternative[]>;
};

const DATABASE_CHECKS: SlotChecks = { slotIsOpen, freshAlternatives };

/**
 * One booking, in the caller's withTenant transaction. An overlap with another active booking is
 * refused by the database (bookings_no_overlap) and comes back as SLOT_TAKEN. The insert runs in
 * a savepoint so that refusal leaves the surrounding transaction usable.
 */
export async function createBooking(
  tx: Tx,
  input: CreateInput,
  checks: SlotChecks = DATABASE_CHECKS,
): Promise<CreateResult> {
  const [stored] = await tx.select().from(services).where(eq(services.id, input.serviceId));
  if (!stored) return { ok: false, code: "NOT_FOUND" };
  // A plan without deposits (Starter) takes none, even if the service still has one saved from
  // before the plan changed (F16.1, F22).
  const standing = await billingStanding(tx, input.tenantId, input.now);
  const service = { ...stored, depositCents: depositOn(standing, stored.depositCents) };
  // FOR SHARE: archiving this person in parallel waits until this booking commits or fails.
  // Another tenant's staff member isn't visible here (row security), so it reads as NOT_FOUND.
  const [member] = await tx
    .select({ active: staff.active })
    .from(staff)
    .where(eq(staff.id, input.staffId))
    .for("share");
  if (!member) return { ok: false, code: "NOT_FOUND" };
  if (!member.active) return { ok: false, code: "STAFF_INACTIVE" };
  const links = await tx
    .select({ serviceId: staffServices.serviceId })
    .from(staffServices)
    .where(eq(staffServices.staffId, input.staffId));

  // Holds that ran out no longer hold the time (PRD F7.2). The hold time is cleared with the
  // status: only a pending booking has one (the stricter form of bookings_hold_check).
  await tx
    .update(bookings)
    .set({ status: "expired", holdExpiresAt: null, updatedAt: input.now })
    .where(
      and(
        eq(bookings.staffId, input.staffId),
        eq(bookings.status, "pending_payment"),
        lt(bookings.holdExpiresAt, input.now),
      ),
    );

  const plan = planBooking({
    tenantId: input.tenantId,
    service,
    staffId: input.staffId,
    staffServiceIds: new Set(links.map((l) => l.serviceId)),
    clientId: input.clientId,
    start: input.start,
    status: input.status ?? { kind: "new" },
    now: input.now,
    source: input.source,
    manageTokenHash: input.manageTokenHash,
    clientTimezone: input.clientTimezone,
    clientNote: input.clientNote,
  });
  if (!plan.ok) return plan;

  const ask = {
    tenantId: input.tenantId,
    serviceId: input.serviceId,
    staffId: input.staffId,
    start: input.start,
    now: input.now,
  };
  const taken = async (): Promise<CreateResult> => ({
    ok: false,
    code: "SLOT_TAKEN",
    alternatives: await checks.freshAlternatives(tx, {
      ...ask,
      staffId: input.staffChoice ?? input.staffId,
    }),
  });
  // Hours, breaks, time off, notice, horizon and other bookings, as the engine sees them now.
  if (!(await checks.slotIsOpen(tx, ask))) return taken();

  await tx.execute(sql`savepoint create_booking`);
  try {
    const [row] = await tx
      .insert(bookings)
      .values(plan.row)
      .returning({ id: bookings.id, status: bookings.status });
    await tx.insert(bookingEvents).values({
      tenantId: input.tenantId,
      bookingId: row!.id,
      type: "created",
      actor: input.actor,
      data:
        input.status?.kind === "deposit_not_taken" && service.depositCents > 0
          ? { status: row!.status, deposit: "not_taken" }
          : { status: row!.status },
      createdAt: input.now,
    });
    await tx.execute(sql`release savepoint create_booking`);
    return { ok: true, bookingId: row!.id, status: row!.status as BookingStatus };
  } catch (error) {
    await tx.execute(sql`rollback to savepoint create_booking`);
    // The other booking has committed by now (Postgres waits for it), so a fresh read sees it.
    if (isExclusionViolation(error)) return taken();
    throw error;
  }
}
