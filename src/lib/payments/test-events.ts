// Razorpay webhook events as Razorpay sends them (shapes from razorpay.com/docs/webhooks/payloads,
// read 23 Dec 2026), signed with a webhook secret. Razorpay can't reach this machine, so
// `pnpm webhook:send` and the tests use these. Never used by the app itself.

import { randomBytes } from "node:crypto";
import { depositNotes, subscriptionNotes } from "./marker";
import { hmacHex } from "./signatures";

export type TestEventType = "order.paid" | "payment.failed" | "refund.processed" | "refund.failed";

export type TestEventInput = {
  tenantId: string;
  bookingId: string;
  orderId: string;
  paymentId: string;
  amountCents: number;
  currency?: string;
  refundId?: string;
  /** Unix seconds. */
  createdAt?: number;
  /** Override the notes, e.g. another app's event on the same account. */
  notes?: Record<string, string> | [];
};

export function testEventId(): string {
  return `evt_test${randomBytes(8).toString("hex")}`;
}

export function buildEvent(type: TestEventType, i: TestEventInput): Record<string, unknown> {
  const created = i.createdAt ?? Math.floor(Date.now() / 1000);
  const notes = i.notes ?? depositNotes(i.tenantId, i.bookingId);
  const currency = i.currency ?? "USD";
  const failed = type === "payment.failed";
  const payment = {
    id: i.paymentId,
    entity: "payment",
    amount: i.amountCents,
    currency,
    status: failed ? "failed" : "captured",
    order_id: i.orderId,
    method: "card",
    captured: !failed,
    amount_refunded: type.startsWith("refund.") ? i.amountCents : 0,
    email: "client@example.com",
    contact: "+15125550123",
    notes,
    error_code: failed ? "BAD_REQUEST_ERROR" : null,
    error_description: failed ? "Payment failed" : null,
    error_source: failed ? "bank" : null,
    error_step: failed ? "payment_authorization" : null,
    error_reason: failed ? "payment_failed" : null,
    created_at: created,
  };
  const payload: Record<string, unknown> = { payment: { entity: payment } };
  const contains = ["payment"];
  if (type === "order.paid") {
    contains.push("order");
    payload.order = {
      entity: {
        id: i.orderId,
        entity: "order",
        amount: i.amountCents,
        amount_paid: i.amountCents,
        amount_due: 0,
        currency,
        receipt: null,
        status: "paid",
        attempts: 1,
        notes,
        created_at: created,
      },
    };
  }
  if (type === "refund.processed" || type === "refund.failed") {
    contains.unshift("refund");
    payload.refund = {
      entity: {
        id: i.refundId ?? "rfnd_test0000000001",
        entity: "refund",
        amount: i.amountCents,
        currency,
        payment_id: i.paymentId,
        notes,
        status: type === "refund.processed" ? "processed" : "failed",
        speed_requested: "normal",
        created_at: created,
      },
    };
  }
  return {
    entity: "event",
    account_id: "acc_test000000000",
    event: type,
    contains,
    payload,
    created_at: created,
  };
}

/** The raw body and the two headers, signed as Razorpay signs them. */
export function signedEvent(
  webhookSecret: string,
  event: Record<string, unknown>,
  eventId = testEventId(),
): { body: string; headers: Record<string, string> } {
  const body = JSON.stringify(event);
  return {
    body,
    headers: {
      "content-type": "application/json",
      "x-razorpay-signature": hmacHex(webhookSecret, body),
      "x-razorpay-event-id": eventId,
    },
  };
}

export type TestSubscription = {
  tenantId: string;
  subscriptionId: string;
  planId: string;
  /** Our plan name, for the notes. */
  plan: string;
  /** Razorpay's status in the event; by default the one its name implies. */
  status?: string;
  currentEnd?: number | null;
  hasScheduledChanges?: boolean;
  createdAt?: number;
  /** Override the notes, e.g. another app's subscription on the same account. */
  notes?: Record<string, string> | [];
};

const IMPLIED: Record<string, string> = {
  "subscription.activated": "active",
  "subscription.charged": "active",
  "subscription.updated": "active",
  "subscription.pending": "pending",
  "subscription.halted": "halted",
  "subscription.cancelled": "cancelled",
  "subscription.completed": "completed",
};

/** A subscription event in Razorpay's shape (razorpay.com/docs/webhooks/subscriptions). */
export function buildSubscriptionEvent(type: string, i: TestSubscription): Record<string, unknown> {
  const created = i.createdAt ?? Math.floor(Date.now() / 1000);
  const end = i.currentEnd === undefined ? created + 30 * 86_400 : i.currentEnd;
  const status = i.status ?? IMPLIED[type] ?? "active";
  return {
    entity: "event",
    account_id: "acc_test000000000",
    event: type,
    contains: ["subscription"],
    payload: {
      subscription: {
        entity: {
          id: i.subscriptionId,
          entity: "subscription",
          plan_id: i.planId,
          customer_id: null,
          status,
          current_start: created,
          current_end: end,
          ended_at: ["cancelled", "completed", "expired"].includes(status) ? created : null,
          quantity: 1,
          notes: i.notes ?? subscriptionNotes(i.tenantId, i.plan, null),
          charge_at: status === "active" ? end : null,
          total_count: 120,
          paid_count: 1,
          remaining_count: 119,
          customer_notify: false,
          has_scheduled_changes: i.hasScheduledChanges ?? false,
          change_scheduled_at: null,
        },
      },
    },
    created_at: created,
  };
}
