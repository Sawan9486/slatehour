// Cancel by the business (PRD F23; the dashboard's cancel). Inside the
// tenant's withTenant transaction; the caller has run requireRole and asks Razorpay for any
// refund after the commit (lib/payments/deposits.ts refundDeposit).
//
// A paid deposit is refunded when the cancel is inside the policy (before start minus the
// cancellation window). A late cancel keeps it (`forfeited`) unless the owner chooses to refund.

import { eq, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookingEvents, bookings, tenants } from "@/lib/db/schema";
import type { DepositStatus } from "@/lib/db/values";
import { selfServiceUntil } from "./policy";

export type StaffCancelResult =
  | { ok: true; bookingId: string; depositStatus: DepositStatus; refundDue: boolean }
  | { ok: false; code: "NOT_FOUND" | "NOT_ACTIVE" };

/** What happens to the deposit. Pure. */
export function depositAfterCancel(
  depositStatus: DepositStatus,
  inPolicy: boolean,
  refundLate: boolean,
): DepositStatus {
  if (depositStatus !== "paid") return depositStatus;
  return inPolicy || refundLate ? "refund_due" : "forfeited";
}

export async function cancelByBusiness(
  tx: Tx,
  input: {
    bookingId: string;
    actor: "owner" | "staff";
    now: Date;
    /** Out of policy only: refund the deposit anyway (owner's choice). */
    refundLate?: boolean;
    /** Staff may cancel only their own bookings; anyone else's reads as NOT_FOUND. */
    onlyStaffId?: string | null;
  },
): Promise<StaffCancelResult> {
  const [b] = await tx
    .select({
      id: bookings.id,
      tenantId: bookings.tenantId,
      staffId: bookings.staffId,
      status: bookings.status,
      startAt: bookings.startAt,
      depositStatus: bookings.depositStatus,
      windowHours: tenants.cancellationWindowHours,
    })
    .from(bookings)
    .innerJoin(tenants, eq(tenants.id, bookings.tenantId))
    .where(eq(bookings.id, input.bookingId))
    .for("update", { of: bookings });
  if (!b || (input.onlyStaffId !== undefined && b.staffId !== input.onlyStaffId)) {
    return { ok: false, code: "NOT_FOUND" };
  }
  if (b.status !== "confirmed" && b.status !== "pending_payment") {
    return { ok: false, code: "NOT_ACTIVE" };
  }
  const inPolicy = input.now.getTime() < selfServiceUntil(b.startAt, b.windowHours).getTime();
  const before = b.depositStatus as DepositStatus;
  const depositStatus = depositAfterCancel(before, inPolicy, input.refundLate === true);
  await tx
    .update(bookings)
    .set({
      status: "canceled",
      canceledAt: input.now,
      canceledBy: input.actor,
      depositStatus,
      holdExpiresAt: null,
      icsSequence: sql`${bookings.icsSequence} + 1`,
      updatedAt: input.now,
    })
    .where(eq(bookings.id, b.id));
  await tx.insert(bookingEvents).values({
    tenantId: b.tenantId,
    bookingId: b.id,
    type: "canceled",
    actor: input.actor,
    data: depositStatus === before ? { inPolicy } : { inPolicy, depositStatus },
    createdAt: input.now,
  });
  return { ok: true, bookingId: b.id, depositStatus, refundDue: depositStatus === "refund_due" };
}
