// Deposits (PRD F9, F23): the Razorpay order for a pending booking, the Checkout report, and the
// refunds. The webhook that confirms bookings is in webhook.ts.
//
// Every Razorpay call happens outside a database transaction (ARCHITECTURE section 6) and is safe
// to repeat: an order is stored only if the booking has none yet, and a refund always carries
// the same idempotency key for the same booking.

import { and, eq, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookingEvents, bookings } from "@/lib/db/schema";
import type { BookingStatus, DepositStatus } from "@/lib/db/values";
import { depositNotes } from "./marker";
import { DEPOSIT_CURRENCY, type PaymentProvider, type ProviderError } from "./provider";

/** How deposits reach the database and Razorpay. Tests pass their own. */
export type DepositDeps = {
  provider: PaymentProvider;
  withTenant: <T>(tenantId: string, fn: (tx: Tx) => Promise<T>) => Promise<T>;
};

/** The receipt Razorpay keeps with the order: ≤ 40 characters, unique per order. */
export function receiptFor(bookingId: string, now: Date): string {
  return `sh_${bookingId.replaceAll("-", "")}_${now.getTime().toString(36)}`.slice(0, 40);
}

/**
 * The refund's X-Refund-Idempotency key: made from the booking ID only, so every retry for the
 * booking (a second tab, the expire-holds job, a webhook) asks for the same one refund.
 * Razorpay wants 10+ characters of [A-Za-z0-9_-].
 */
export function refundKeyFor(bookingId: string): string {
  return `slatehour_refund_${bookingId.replaceAll("-", "")}`;
}

export type PayableBooking = {
  id: string;
  tenantId: string;
  status: BookingStatus;
  depositCents: number;
  depositStatus: DepositStatus;
  holdExpiresAt: Date | null;
  paymentOrderId: string | null;
};

async function payable(tx: Tx, bookingId: string): Promise<PayableBooking | null> {
  const [row] = await tx
    .select({
      id: bookings.id,
      tenantId: bookings.tenantId,
      status: bookings.status,
      depositCents: bookings.depositCents,
      depositStatus: bookings.depositStatus,
      holdExpiresAt: bookings.holdExpiresAt,
      paymentOrderId: bookings.paymentOrderId,
    })
    .from(bookings)
    .where(eq(bookings.id, bookingId));
  return row
    ? {
        ...row,
        status: row.status as BookingStatus,
        depositStatus: row.depositStatus as DepositStatus,
      }
    : null;
}

/** A booking the client can still pay for: pending, held past `now`, deposit owed. */
export function canPay(b: PayableBooking, now: Date): boolean {
  return (
    b.status === "pending_payment" &&
    b.depositStatus === "pending" &&
    b.depositCents > 0 &&
    b.holdExpiresAt !== null &&
    b.holdExpiresAt.getTime() > now.getTime()
  );
}

export type OrderResult =
  | { ok: true; orderId: string; amountCents: number; holdExpiresAt: Date }
  | { ok: false; code: "NOT_PAYABLE" }
  | { ok: false; code: "PROVIDER"; error: ProviderError };

/**
 * The booking's Razorpay order, made once (F9.1). The amount is the deposit copied from the
 * service row when the booking was made, never anything from the browser. If two requests race,
 * both may create an order but only the first is stored; the other is never paid.
 */
export async function ensureOrder(
  deps: DepositDeps,
  tenantId: string,
  bookingId: string,
  now: Date,
): Promise<OrderResult> {
  const before = await deps.withTenant(tenantId, (tx) => payable(tx, bookingId));
  if (!before || !canPay(before, now)) return { ok: false, code: "NOT_PAYABLE" };
  if (before.paymentOrderId) {
    return {
      ok: true,
      orderId: before.paymentOrderId,
      amountCents: before.depositCents,
      holdExpiresAt: before.holdExpiresAt!,
    };
  }
  const created = await deps.provider.createOrder({
    amountCents: before.depositCents,
    currency: DEPOSIT_CURRENCY,
    receipt: receiptFor(bookingId, now),
    notes: depositNotes(tenantId, bookingId),
  });
  if (!created.ok) {
    console.error(
      `Razorpay order for booking ${bookingId} failed: ${created.error.code} (${created.error.status}).`,
    );
    return { ok: false, code: "PROVIDER", error: created.error };
  }
  if (created.value.amountCents !== before.depositCents) {
    console.error(`Razorpay order for booking ${bookingId} came back with another amount.`);
    return {
      ok: false,
      code: "PROVIDER",
      error: { status: 200, code: "AMOUNT_MISMATCH", description: "Order amount differs." },
    };
  }
  return deps.withTenant(tenantId, async (tx) => {
    const [stored] = await tx
      .update(bookings)
      .set({ paymentOrderId: created.value.orderId, updatedAt: now })
      .where(and(eq(bookings.id, bookingId), isNull(bookings.paymentOrderId)))
      .returning({ orderId: bookings.paymentOrderId });
    if (stored) {
      await tx.insert(bookingEvents).values({
        tenantId,
        bookingId,
        type: "payment_order_created",
        actor: "system",
        data: { orderId: created.value.orderId, amountCents: before.depositCents },
        createdAt: now,
      });
    }
    const after = await payable(tx, bookingId);
    if (!after?.paymentOrderId || !canPay(after, now)) return { ok: false, code: "NOT_PAYABLE" };
    return {
      ok: true,
      orderId: after.paymentOrderId,
      amountCents: after.depositCents,
      holdExpiresAt: after.holdExpiresAt!,
    };
  });
}

export type ReportResult = { ok: true } | { ok: false; code: "BAD_SIGNATURE" | "NOT_FOUND" };

/**
 * Checkout said the payment succeeded (F9.4). The signature is checked against the order ID in
 * OUR row, never one from the browser. A match only lets the page show "Confirming your
 * payment…" and is noted in the audit log; the order.paid webhook is what confirms.
 */
export async function reportPayment(
  deps: DepositDeps,
  tenantId: string,
  input: { bookingId: string; paymentId: string; signature: string },
  now: Date,
): Promise<ReportResult> {
  return deps.withTenant(tenantId, async (tx) => {
    const b = await payable(tx, input.bookingId);
    if (!b?.paymentOrderId) return { ok: false, code: "NOT_FOUND" };
    if (
      !/^pay_[A-Za-z0-9]{6,40}$/.test(input.paymentId) ||
      !deps.provider.checkoutSignatureMatches(b.paymentOrderId, input.paymentId, input.signature)
    ) {
      return { ok: false, code: "BAD_SIGNATURE" };
    }
    await tx.insert(bookingEvents).values({
      tenantId,
      bookingId: b.id,
      type: "payment_reported",
      actor: "client",
      data: { paymentId: input.paymentId },
      createdAt: now,
    });
    return { ok: true };
  });
}

export type RefundOutcome =
  | { ok: true; refundId: string }
  | { ok: false; code: "NOTHING_TO_REFUND" }
  | { ok: false; code: "PROVIDER"; error: ProviderError };

/**
 * Refunds a `refund_due` deposit in full (F23). On acceptance the booking becomes `refunded` with
 * the refund ID; on failure it stays `refund_due` for the expire-holds job to retry with the same
 * key. Safe to call twice at once: Razorpay sees one idempotency key, and only a `refund_due`
 * row is moved on.
 */
export async function refundDeposit(
  deps: DepositDeps,
  tenantId: string,
  bookingId: string,
  now: Date,
): Promise<RefundOutcome> {
  const due = await deps.withTenant(tenantId, async (tx) => {
    const [row] = await tx
      .select({
        paymentId: bookings.paymentId,
        depositCents: bookings.depositCents,
        depositStatus: bookings.depositStatus,
      })
      .from(bookings)
      .where(eq(bookings.id, bookingId));
    return row?.depositStatus === "refund_due" && row.paymentId ? row : null;
  });
  if (!due) return { ok: false, code: "NOTHING_TO_REFUND" };

  const asked = await deps.provider.refund({
    paymentId: due.paymentId!,
    amountCents: due.depositCents,
    idempotencyKey: refundKeyFor(bookingId),
    notes: depositNotes(tenantId, bookingId),
  });

  return deps.withTenant(tenantId, async (tx) => {
    if (!asked.ok) {
      console.error(
        `Refund for booking ${bookingId} failed: ${asked.error.code} (${asked.error.status}); the next expire-holds run retries it.`,
      );
      await tx.insert(bookingEvents).values({
        tenantId,
        bookingId,
        type: "refund_request_failed",
        actor: "system",
        data: { code: asked.error.code, status: asked.error.status },
        createdAt: now,
      });
      return { ok: false, code: "PROVIDER", error: asked.error } as const;
    }
    const [moved] = await tx
      .update(bookings)
      .set({ depositStatus: "refunded", refundId: asked.value.refundId, updatedAt: now })
      .where(and(eq(bookings.id, bookingId), eq(bookings.depositStatus, "refund_due")))
      .returning({ id: bookings.id });
    if (moved) {
      await tx.insert(bookingEvents).values({
        tenantId,
        bookingId,
        type: "refund_requested",
        actor: "system",
        data: { refundId: asked.value.refundId, status: asked.value.status },
        createdAt: now,
      });
    }
    return { ok: true, refundId: asked.value.refundId } as const;
  });
}

/** Every `refund_due` booking in one tenant with a payment to refund: for the job's retry. */
export async function refundsDue(tx: Tx): Promise<string[]> {
  const rows = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.depositStatus, "refund_due"), sql`${bookings.paymentId} is not null`));
  return rows.map((r) => r.id);
}
