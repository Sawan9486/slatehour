// Booking history in plain English (PRD F25). Pure: the page passes the zone and staff names.

import type { Actor } from "@/lib/db/values";
import { formatCents } from "@/lib/money";
import { clockOf, shortDateOf } from "@/lib/public/slot-format";

export type HistoryContext = {
  zone: string;
  /** Staff names by ID, for reschedules that changed the person. */
  staffNames: Record<string, string>;
  depositCents: number;
};

const WHO: Record<Actor, string> = {
  client: "the client",
  owner: "the owner",
  staff: "staff",
  system: "Slatehour",
};

const cap = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function when(iso: string, zone: string): string {
  return `${shortDateOf(iso, zone)} at ${clockOf(iso, zone)}`;
}

/** Who did it, for the line under the sentence: "By the client", "Automatic". */
export function actorLabel(actor: Actor): string {
  return actor === "system" ? "Automatic" : `By ${WHO[actor]}`;
}

/**
 * One event as a sentence. Unknown types still read sensibly ("Payment mismatch"), so a new event
 * written by later code shows up before this list learns its wording.
 */
export function describeEvent(
  type: string,
  actor: Actor,
  data: Record<string, unknown>,
  ctx: HistoryContext,
): string {
  const deposit =
    ctx.depositCents > 0 ? `the ${formatCents(ctx.depositCents)} deposit` : "the deposit";
  switch (type) {
    case "created": {
      const where = actor === "client" ? "online" : "in the dashboard";
      if (data.status === "pending_payment") {
        return `Booked ${where}, held for ${deposit}.`;
      }
      if (data.deposit === "not_taken") {
        return `Booked ${where} and confirmed; ${deposit} wasn't taken.`;
      }
      return `Booked ${where} and confirmed.`;
    }
    case "rescheduled": {
      const from = str(data.from);
      const to = str(data.to);
      const moved =
        from && to
          ? `Moved from ${when(from, ctx.zone)} to ${when(to, ctx.zone)}`
          : "Moved to a new time";
      const staffTo = str(data.staffTo);
      const person = staffTo && ctx.staffNames[staffTo] ? `, with ${ctx.staffNames[staffTo]}` : "";
      return `${moved}${person}.`;
    }
    case "canceled": {
      const base = "Canceled";
      if (data.depositStatus === "refund_due") return `${base}; ${deposit} is due back.`;
      if (data.depositStatus === "refunded") return `${base}; ${deposit} was refunded.`;
      if (data.depositStatus === "forfeited") return `${base}; ${deposit} is kept.`;
      if (data.inPolicy === false) return `${base} inside the cancellation window.`;
      return `${base}.`;
    }
    case "completed":
      return "Marked completed.";
    case "no_show":
      return data.depositStatus === "forfeited"
        ? `Marked no-show; ${deposit} is kept.`
        : "Marked no-show.";
    case "hold_expired":
      return "The hold ran out before the deposit was paid, so the time was released.";
    case "payment_order_created":
      return "Deposit payment started.";
    case "payment_reported":
      return "The client finished paying; waiting for Razorpay to confirm.";
    case "deposit_paid":
      return data.late === true
        ? `${cap(deposit)} arrived after the hold ran out; the booking was confirmed again.`
        : `${cap(deposit)} was paid.`;
    case "payment_failed":
      return "A deposit payment failed. Nothing was charged.";
    case "payment_mismatch":
      return "A payment arrived that didn't match the deposit, so it is being refunded.";
    case "duplicate_payment":
      return "A second payment arrived for a deposit already paid, so it is being refunded.";
    case "late_payment_refund_due":
      return "A payment arrived after the time was released, so it is being refunded.";
    case "refund_requested":
      return "Refund requested from Razorpay.";
    case "refund_request_failed":
      return "The refund request didn't go through. The hourly job will try again.";
    case "refund_processed":
    case "deposit_refunded":
      return `${cap(deposit)} was refunded.`;
    case "refund_failed":
      return "Razorpay reported the refund failed. The hourly job will try again.";
    default: {
      const words = type.replace(/_/g, " ");
      return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
    }
  }
}

/** Razorpay references worth showing next to a payment line, for matching the dashboard. */
export function eventReference(data: Record<string, unknown>): string | null {
  return str(data.paymentId) ?? str(data.refundId) ?? str(data.orderId);
}
