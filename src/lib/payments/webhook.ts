// POST /api/razorpay/webhook (PRD F9.5, F9.7, F9.10, F16.7 to F16.11, F23; ARCHITECTURE section 6).
//
// 1. The X-Razorpay-Signature over the raw body, in constant time. Bad or missing: 400, nothing
//    stored.
// 2. Other apps may use the same Razorpay account: an event whose notes don't carry
//    Slatehour's marker gets 200 and is neither stored nor read further.
// 3. In one withTenant transaction (the tenant from the marker; row security means only that
//    tenant's booking can match): store the event ID in payment_events, apply the event, mark it
//    processed. An ID already processed gets 200 and changes nothing. If applying fails, the
//    transaction rolls back, the error is recorded on its own, and the answer is 500 so Razorpay
//    sends it again.
// 4. Razorpay calls (refunds) and email copies happen after the commit (`after`), so the answer
//    comes well within Razorpay's 5 seconds.
//
// Deposits are handled here; subscription events in lib/billing/events.ts, through the same steps.
// Events can arrive in any order and more than once; no handler relies on another having run.

import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { bookingEvents, bookings, paymentEvents } from "@/lib/db/schema";
import type { BookingStatus, DepositStatus } from "@/lib/db/values";
import { isExclusionViolation } from "@/lib/booking/create";
import {
  applySubscriptionEvent,
  cancelReplaced,
  SUBSCRIPTION_EVENTS,
  type SubscriptionEvent,
} from "@/lib/billing/events";
import type { BillingDeps } from "@/lib/billing/subscribe";
import type { WrittenEmail } from "@/lib/email/send";
import { readMarker, readSubscriptionMarker, type Marker } from "./marker";
import { refundDeposit, type DepositDeps } from "./deposits";
import { DEPOSIT_CURRENCY } from "./provider";
import { subscriptionOf } from "./razorpay";

export type WebhookDeps = DepositDeps & {
  now: () => Date;
  /** The booked emails for a confirmed booking, written in the webhook's transaction. */
  writeBookedEmails: (
    tx: Tx,
    tenantId: string,
    bookingId: string,
    now: Date,
  ) => Promise<WrittenEmail[]>;
  /** Sends owner copies of written emails after the commit (does nothing in outbox mode). */
  deliver: (tenantId: string, written: WrittenEmail[]) => Promise<void>;
  /** Subscription billing, or null while its plans aren't set up. */
  billing: BillingDeps | null;
};

export type WebhookResult = {
  status: 200 | 400 | 500;
  body: { ok: boolean; result?: string; error?: string };
  /** Work for after the answer has gone: refunds and email copies. */
  after?: () => Promise<void>;
};

const notes = z.unknown().optional();
const paymentEntity = z.object({
  id: z.string(),
  order_id: z.string().nullish(),
  amount: z.number().int(),
  currency: z.string(),
  status: z.string(),
  error_code: z.string().nullish(),
  error_reason: z.string().nullish(),
  notes,
});
const orderEntity = z.object({
  id: z.string(),
  amount_paid: z.number().int(),
  currency: z.string(),
  status: z.string(),
  notes,
});
const refundEntity = z.object({
  id: z.string(),
  payment_id: z.string(),
  amount: z.number().int(),
  status: z.string(),
  notes,
});

const envelope = z.object({
  event: z.string().max(100),
  created_at: z.number().int().positive(),
  payload: z.record(z.string(), z.unknown()),
});

type Payment = z.infer<typeof paymentEntity>;
type Order = z.infer<typeof orderEntity>;
type Refund = z.infer<typeof refundEntity>;

function entity<T extends z.ZodType>(payload: Record<string, unknown>, key: string, schema: T) {
  const parsed = z.object({ entity: schema }).safeParse(payload[key]);
  return parsed.success ? ((parsed.data as { entity: unknown }).entity as z.infer<T>) : null;
}

const HANDLED = ["order.paid", "payment.failed", "refund.processed", "refund.failed"] as const;
type Handled = (typeof HANDLED)[number];

type Parsed =
  | { type: "order.paid"; order: Order; payment: Payment }
  | { type: "payment.failed"; payment: Payment }
  | { type: "refund.processed" | "refund.failed"; refund: Refund; payment: Payment | null };

function parse(type: Handled, payload: Record<string, unknown>): Parsed | null {
  switch (type) {
    case "order.paid": {
      const order = entity(payload, "order", orderEntity);
      const payment = entity(payload, "payment", paymentEntity);
      return order && payment ? { type, order, payment } : null;
    }
    case "payment.failed": {
      const payment = entity(payload, "payment", paymentEntity);
      return payment ? { type, payment } : null;
    }
    case "refund.processed":
    case "refund.failed": {
      const refund = entity(payload, "refund", refundEntity);
      return refund ? { type, refund, payment: entity(payload, "payment", paymentEntity) } : null;
    }
  }
}

/** Slatehour's marker from the first entity that carries one. */
function markerOf(p: Parsed): Marker | null {
  const candidates =
    p.type === "order.paid"
      ? [p.order.notes, p.payment.notes]
      : p.type === "payment.failed"
        ? [p.payment.notes]
        : [p.refund.notes, p.payment?.notes];
  for (const n of candidates) {
    const m = readMarker(n);
    if (m) return m;
  }
  return null;
}

const ok = (result: string, after?: () => Promise<void>): WebhookResult => ({
  status: 200,
  body: { ok: true, result },
  after,
});

/** The webhook, from the raw body and the two Razorpay headers. */
export async function handleWebhook(
  deps: WebhookDeps,
  rawBody: string,
  headers: { signature: string | null; eventId: string | null },
): Promise<WebhookResult> {
  if (!headers.signature || !deps.provider.webhookSignatureMatches(rawBody, headers.signature)) {
    return { status: 400, body: { ok: false, error: "BAD_SIGNATURE" } };
  }
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { ok: false, error: "BAD_JSON" } };
  }
  const env = envelope.safeParse(json);
  if (!env.success) return { status: 400, body: { ok: false, error: "BAD_EVENT" } };
  const eventAt = new Date(env.data.created_at * 1000);
  if ((SUBSCRIPTION_EVENTS as readonly string[]).includes(env.data.event)) {
    return subscriptionEvent(
      deps,
      env.data.event as SubscriptionEvent,
      env.data.payload,
      eventAt,
      headers.eventId,
    );
  }
  if (!(HANDLED as readonly string[]).includes(env.data.event)) return ok("ignored: event type");
  const parsed = parse(env.data.event as Handled, env.data.payload);
  if (!parsed) return ok("ignored: unexpected payload");
  const marker = markerOf(parsed);
  if (!marker) return ok("ignored: not slatehour");
  const now = deps.now();
  const event = { id: headers.eventId, type: parsed.type, at: eventAt };
  return processOnce(deps, marker.tenantId, event, now, {
    apply: (tx) => apply(deps, tx, parsed, marker, now),
    after: (applied) => afterWork(deps, marker, applied, now),
  });
}

/** A subscription event (F16.7): the marker is on the subscription itself. */
async function subscriptionEvent(
  deps: WebhookDeps,
  type: SubscriptionEvent,
  payload: Record<string, unknown>,
  eventAt: Date,
  eventId: string | null,
): Promise<WebhookResult> {
  const subscription = subscriptionOf(
    (payload.subscription as { entity?: unknown } | undefined)?.entity,
  );
  if (!subscription) return ok("ignored: unexpected payload");
  const marker = readSubscriptionMarker(subscription.notes);
  if (!marker) return ok("ignored: not slatehour");
  const { billing } = deps;
  if (!billing) {
    // Ours, but the plan IDs aren't set on this server: ask Razorpay to send it again.
    console.error(`Razorpay webhook ${type}: billing isn't set up; Razorpay retries it.`);
    return { status: 500, body: { ok: false, error: "RETRY" } };
  }
  const now = deps.now();
  return processOnce(deps, marker.tenantId, { id: eventId, type, at: eventAt }, now, {
    apply: (tx) =>
      applySubscriptionEvent(tx, {
        tenantId: marker.tenantId,
        subscription,
        eventAt,
        config: billing.config,
        now,
      }),
    after: (applied) =>
      applied.matched
        ? async () => {
            await cancelReplaced(billing, marker.tenantId);
          }
        : undefined,
  });
}

/**
 * Stores the event ID and applies the event in one transaction, once. A processed ID changes
 * nothing; a failure rolls back, is recorded on its own and answers 500 so Razorpay retries.
 */
async function processOnce<A extends { result: string; matched: boolean }>(
  deps: WebhookDeps,
  tenantId: string,
  event: { id: string | null; type: string; at: Date },
  now: Date,
  work: { apply: (tx: Tx) => Promise<A>; after: (applied: A) => (() => Promise<void>) | undefined },
): Promise<WebhookResult> {
  const eventId = event.id?.trim() ?? "";
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(eventId)) {
    return { status: 400, body: { ok: false, error: "BAD_EVENT_ID" } };
  }
  const { type, at: eventAt } = event;
  try {
    const applied = await deps.withTenant(tenantId, async (tx) => {
      const [row] = await tx
        .insert(paymentEvents)
        .values({ id: eventId, type, eventAt, receivedAt: now })
        .onConflictDoUpdate({ target: paymentEvents.id, set: { receivedAt: now } })
        .returning({ processedAt: paymentEvents.processedAt });
      if (row?.processedAt) return null;
      const outcome = await work.apply(tx);
      await tx
        .update(paymentEvents)
        .set({
          processedAt: now,
          error: null,
          tenantId: outcome.matched ? tenantId : null,
        })
        .where(eq(paymentEvents.id, eventId));
      return outcome;
    });
    return applied ? ok(applied.result, work.after(applied)) : ok("duplicate");
  } catch (error) {
    const code =
      typeof error === "object" && error && "code" in error
        ? String((error as { code: unknown }).code)
        : error instanceof Error
          ? error.name
          : "unknown";
    console.error(`Razorpay webhook ${eventId} (${type}) failed: ${code}. Razorpay retries it.`);
    try {
      await deps.withTenant(tenantId, (tx) =>
        tx
          .insert(paymentEvents)
          .values({ id: eventId, type, eventAt, receivedAt: now, error: code })
          .onConflictDoUpdate({ target: paymentEvents.id, set: { error: code, receivedAt: now } }),
      );
    } catch {
      console.error(`Razorpay webhook ${eventId}: the failure couldn't be recorded either.`);
    }
    return { status: 500, body: { ok: false, error: "RETRY" } };
  }
}

type Applied = {
  result: string;
  matched: boolean;
  emails?: WrittenEmail[];
  refund?: boolean;
};

function afterWork(
  deps: WebhookDeps,
  marker: Marker,
  applied: Applied,
  now: Date,
): (() => Promise<void>) | undefined {
  if (!applied.refund && !applied.emails?.length) return undefined;
  return async () => {
    if (applied.emails?.length) await deps.deliver(marker.tenantId, applied.emails);
    if (applied.refund) await refundDeposit(deps, marker.tenantId, marker.bookingId, now);
  };
}

type Locked = {
  id: string;
  tenantId: string;
  status: BookingStatus;
  depositStatus: DepositStatus;
  depositCents: number;
  paymentOrderId: string | null;
  paymentId: string | null;
  refundId: string | null;
  startAt: Date;
};

async function lock(tx: Tx, bookingId: string): Promise<Locked | null> {
  const [row] = await tx
    .select({
      id: bookings.id,
      tenantId: bookings.tenantId,
      status: bookings.status,
      depositStatus: bookings.depositStatus,
      depositCents: bookings.depositCents,
      paymentOrderId: bookings.paymentOrderId,
      paymentId: bookings.paymentId,
      refundId: bookings.refundId,
      startAt: bookings.startAt,
    })
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .for("update");
  return row
    ? {
        ...row,
        status: row.status as BookingStatus,
        depositStatus: row.depositStatus as DepositStatus,
      }
    : null;
}

async function audit(
  tx: Tx,
  b: Locked,
  type: string,
  data: Record<string, unknown>,
  now: Date,
): Promise<void> {
  await tx
    .insert(bookingEvents)
    .values({ tenantId: b.tenantId, bookingId: b.id, type, actor: "system", data, createdAt: now });
}

async function apply(
  deps: WebhookDeps,
  tx: Tx,
  p: Parsed,
  marker: Marker,
  now: Date,
): Promise<Applied> {
  const b = await lock(tx, marker.bookingId);
  if (!b) return { result: "no matching booking", matched: false };
  switch (p.type) {
    case "order.paid":
      return orderPaid(deps, tx, b, p.order, p.payment, now);
    case "payment.failed": {
      if (!b.paymentOrderId || p.payment.order_id !== b.paymentOrderId) {
        return { result: "no matching booking", matched: false };
      }
      // Audit only (F9.5): the hold stays and the client can try again on the same order.
      await audit(
        tx,
        b,
        "payment_failed",
        {
          paymentId: p.payment.id,
          code: p.payment.error_code ?? null,
          reason: p.payment.error_reason ?? null,
        },
        now,
      );
      return { result: "payment failure noted", matched: true };
    }
    case "refund.processed":
    case "refund.failed":
      return refundEvent(tx, b, p.type, p.refund, now);
  }
}

async function orderPaid(
  deps: WebhookDeps,
  tx: Tx,
  b: Locked,
  order: Order,
  payment: Payment,
  now: Date,
): Promise<Applied> {
  if (!b.paymentOrderId || order.id !== b.paymentOrderId || payment.order_id !== order.id) {
    return { result: "no matching booking", matched: false };
  }
  // Already recorded (the same payment through another event ID): nothing more to do.
  if (b.paymentId === payment.id) return { result: "already applied", matched: true };
  if (
    payment.amount !== b.depositCents ||
    payment.currency !== DEPOSIT_CURRENCY ||
    payment.status !== "captured"
  ) {
    await audit(
      tx,
      b,
      "payment_mismatch",
      {
        paymentId: payment.id,
        amount: payment.amount,
        currency: payment.currency,
        status: payment.status,
      },
      now,
    );
    return { result: "payment does not match the deposit", matched: true };
  }
  if (b.paymentId) {
    // A second payment for a booking already paid: give it back.
    await audit(tx, b, "duplicate_payment", { paymentId: payment.id }, now);
    return { result: "second payment ignored", matched: true };
  }

  const startAhead = b.startAt.getTime() > now.getTime();
  if (
    b.depositStatus === "pending" &&
    startAhead &&
    (b.status === "pending_payment" || b.status === "expired")
  ) {
    // Pending: our hold still blocks the time, so this can't clash. Expired (F9.7): the time
    // may have gone; the exclusion constraint decides, inside a savepoint.
    await tx.execute(sql`savepoint confirm_paid`);
    try {
      await tx
        .update(bookings)
        .set({
          status: "confirmed",
          depositStatus: "paid",
          paymentId: payment.id,
          holdExpiresAt: null,
          updatedAt: now,
        })
        .where(eq(bookings.id, b.id));
      await tx.execute(sql`release savepoint confirm_paid`);
    } catch (error) {
      await tx.execute(sql`rollback to savepoint confirm_paid`);
      if (!isExclusionViolation(error)) throw error;
      return refundLate(tx, b, payment, "slot_taken", now);
    }
    await audit(
      tx,
      b,
      "deposit_paid",
      { paymentId: payment.id, late: b.status === "expired" },
      now,
    );
    const emails = await deps.writeBookedEmails(tx, b.tenantId, b.id, now);
    return { result: "confirmed", matched: true, emails };
  }
  return refundLate(
    tx,
    b,
    payment,
    b.status === "canceled" ? "canceled" : startAhead ? "not_payable" : "started",
    now,
  );
}

/** A payment we can't keep (F9.7): store it, mark the refund due; it's asked for after commit. */
async function refundLate(
  tx: Tx,
  b: Locked,
  payment: Payment,
  reason: string,
  now: Date,
): Promise<Applied> {
  await tx
    .update(bookings)
    .set({ depositStatus: "refund_due", paymentId: payment.id, updatedAt: now })
    .where(eq(bookings.id, b.id));
  await audit(tx, b, "late_payment_refund_due", { paymentId: payment.id, reason }, now);
  return { result: `refund due (${reason})`, matched: true, refund: true };
}

async function refundEvent(
  tx: Tx,
  b: Locked,
  type: "refund.processed" | "refund.failed",
  refund: Refund,
  now: Date,
): Promise<Applied> {
  if (!b.paymentId || refund.payment_id !== b.paymentId) {
    return { result: "no matching booking", matched: false };
  }
  if (type === "refund.processed") {
    // Usually our own request already set refunded; this may come first.
    if (b.depositStatus === "refund_due" || (b.depositStatus === "refunded" && !b.refundId)) {
      await tx
        .update(bookings)
        .set({ depositStatus: "refunded", refundId: refund.id, updatedAt: now })
        .where(eq(bookings.id, b.id));
    }
    await audit(tx, b, "refund_processed", { refundId: refund.id }, now);
    return { result: "refund processed", matched: true };
  }
  // refund.failed: due again; the expire-holds job asks again with the booking's key (F23).
  if (b.depositStatus === "refunded" || b.depositStatus === "refund_due") {
    await tx
      .update(bookings)
      .set({ depositStatus: "refund_due", updatedAt: now })
      .where(and(eq(bookings.id, b.id)));
  }
  await audit(tx, b, "refund_failed", { refundId: refund.id }, now);
  return { result: "refund due again", matched: true };
}
