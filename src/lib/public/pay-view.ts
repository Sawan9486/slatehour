// What the pay page (/b/{slug}/pay/{id}, PRD F9) shows for a booking, found by the manage token
// the booking flow left in the pay cookie. Inside the tenant's withTenant transaction.

import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookings } from "@/lib/db/schema";
import type { Alternative } from "@/lib/booking/alternatives";
import { freshAlternatives } from "@/lib/slots/recheck";
import { bookingByTokenHash, type BookingView } from "./booking-view";

export type PayState =
  /** Held and owed: the pay button. */
  | "pay"
  /** Paid and confirmed: the page sends the browser to the confirmation. */
  | "confirmed"
  /** Paid after the hold ran out and the time had gone (F9.7): refunded, with alternatives. */
  | "refunded_taken"
  /** Paid for a booking that was canceled meanwhile: refunded. */
  | "refunded_canceled"
  /** The hold ran out with no payment: the time is free again. */
  | "hold_over";

export type PayView = {
  booking: BookingView;
  state: PayState;
  holdExpiresAt: Date | null;
  alternatives: Alternative[];
};

export function payStateOf(
  b: {
    status: string;
    depositStatus: string;
    paymentId: string | null;
    holdExpiresAt: Date | null;
  },
  now: Date,
): PayState {
  const refunding =
    (b.depositStatus === "refund_due" || b.depositStatus === "refunded") && b.paymentId !== null;
  if (b.status === "confirmed" || b.status === "completed" || b.status === "no_show") {
    return "confirmed";
  }
  if (refunding) return b.status === "canceled" ? "refunded_canceled" : "refunded_taken";
  if (
    b.status === "pending_payment" &&
    b.depositStatus === "pending" &&
    b.holdExpiresAt &&
    b.holdExpiresAt.getTime() > now.getTime()
  ) {
    return "pay";
  }
  return "hold_over";
}

export async function payView(
  tx: Tx,
  input: { tenantId: string; tokenHash: Buffer; bookingId: string; now: Date },
): Promise<PayView | null> {
  const booking = await bookingByTokenHash(tx, input.tokenHash, input.now, input.bookingId);
  if (!booking) return null;
  const [extra] = await tx
    .select({ paymentId: bookings.paymentId, holdExpiresAt: bookings.holdExpiresAt })
    .from(bookings)
    .where(eq(bookings.id, booking.id));
  const state = payStateOf({ ...booking, ...extra! }, input.now);
  const alternatives =
    state === "refunded_taken" || state === "hold_over"
      ? await freshAlternatives(tx, {
          tenantId: input.tenantId,
          serviceId: booking.serviceId,
          staffId: booking.staffId,
          start: booking.startAt,
          now: input.now,
        })
      : [];
  return { booking, state, holdExpiresAt: extra!.holdExpiresAt, alternatives };
}
