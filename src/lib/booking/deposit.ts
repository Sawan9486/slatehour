// How a new public booking treats a deposit, and the one sentence every page and email uses for
// a booking's deposit. One place for both, so the flow and the wording can't drift apart.
//
// With Razorpay configured (lib/payments/provider.ts), a deposit service books as
// pending_payment with a 30-minute hold and the client pays on /b/{slug}/pay/{id}. Without it,
// the booking is confirmed at once, the deposit owed and never shown as paid.

import { formatCents } from "@/lib/money";
import type { BookingStatus, DepositStatus } from "@/lib/db/values";
import type { StatusChoice } from "./create";

export function newPublicBookingStatus(
  depositsOnline: boolean,
): Extract<StatusChoice, { kind: "new" } | { kind: "deposit_not_taken" }> {
  return depositsOnline ? { kind: "new" } : { kind: "deposit_not_taken" };
}

/** Refunds reach the card in this time (PRD F23); every refund sentence says it. */
export const REFUND_TIME = "5 to 7 working days";

/**
 * The deposit sentence for a booking, or null when there's nothing to say: no deposit, or one
 * still being paid for (the pay page speaks for itself). Never says "paid" unless it is.
 */
export function depositNote(
  depositCents: number,
  depositStatus: DepositStatus | string,
  status: BookingStatus | string = "confirmed",
): string | null {
  if (depositCents <= 0) return null;
  const amount = formatCents(depositCents);
  switch (depositStatus) {
    case "paid":
      return `Your ${amount} deposit is paid.`;
    case "refund_due":
    case "refunded":
      return `We're refunding your ${amount} deposit in full. It reaches your card in ${REFUND_TIME}.`;
    case "forfeited":
      return `The ${amount} deposit was kept, as the cancellation policy says.`;
    default:
      // pending: being paid for, or never taken.
      if (status === "pending_payment") return null;
      if (status === "confirmed" || status === "completed" || status === "no_show") {
        return "No deposit was taken. Online deposits aren't switched on in this demo yet.";
      }
      return "No deposit was taken, so there is nothing to refund.";
  }
}
