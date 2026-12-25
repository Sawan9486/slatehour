// pnpm webhook:send <event> <slug> <bookingId> [--payment pay_…] [--refund rfnd_…] [--event-id …]
//
// Posts a signed Razorpay test event for one booking to the local app's webhook
// (NEXT_PUBLIC_APP_URL, else http://localhost:3000). Razorpay can't reach localhost, so this
// stands in for it (ARCHITECTURE section 6). The booking's tenant, order and deposit are read with
// the app role inside withTenant; the event is signed with RAZORPAY_WEBHOOK_SECRET from
// .env.local. The payment ID is --payment, else the booking's stored one, else the one Checkout
// reported on the pay page, else a made-up test ID. Events: order.paid, payment.failed, refund.processed, refund.failed.
// Refuses any URL that isn't this machine. Prints no secret.
//
// pnpm webhook:send subscription.<event> <slug> <subscriptionId> [--status s] [--plan studio|practice]
//   [--scheduled yes] [--from-razorpay yes] does the same for a subscription this business started.
// With --from-razorpay the event carries the subscription exactly as Razorpay has it now (read
// with the test key), so a hand check works on real state.

import { and, desc, eq } from "drizzle-orm";
import { createDatabase } from "../src/lib/db/client.ts";
import { tenantPublicBySlug } from "../src/lib/db/lookup.ts";
import { billingSubscriptions, bookingEvents, bookings } from "../src/lib/db/schema.ts";
import {
  buildEvent,
  buildSubscriptionEvent,
  signedEvent,
  type TestEventType,
} from "../src/lib/payments/test-events.ts";
import { call, credentialsFrom, describe } from "./lib/razorpay-api.ts";
import { requireUrl } from "./script-env.ts";

const TYPES = ["order.paid", "payment.failed", "refund.processed", "refund.failed"] as const;
const SUBSCRIPTION_TYPES = [
  "activated",
  "charged",
  "updated",
  "pending",
  "halted",
  "cancelled",
  "completed",
].map((e) => `subscription.${e}`);

function usage(message: string): never {
  console.error(`${message}
Usage: pnpm webhook:send <${TYPES.join("|")}> <slug> <bookingId> [--payment pay_…] [--refund rfnd_…] [--event-id id]`);
  process.exit(2);
}

const args = process.argv.slice(2);
const flags = new Map<string, string>();
const positional: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  if (a.startsWith("--")) flags.set(a.slice(2), args[++i] ?? "");
  else positional.push(a);
}
const [type, slug, bookingId] = positional;
if (!type || ![...TYPES, ...SUBSCRIPTION_TYPES].includes(type)) {
  usage("Unknown or missing event type.");
}
if (!slug || !bookingId) usage("Missing slug or booking ID.");

const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
if (!secret)
  usage("RAZORPAY_WEBHOOK_SECRET is not set (pnpm razorpay:keys makes one in .env.local).");
const base = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000");
if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) {
  usage("webhook:send only posts to this machine.");
}

const db = createDatabase(requireUrl("DATABASE_URL"), { max: 1 });
try {
  const tenant = await tenantPublicBySlug(db.pool, slug);
  if (!tenant) usage(`No tenant ${slug}.`);
  if (type.startsWith("subscription.")) {
    await sendSubscription(tenant.id, bookingId);
    process.exit(process.exitCode ?? 0);
  }
  const booking = await db.withTenant(tenant.id, async (tx) => {
    const [row] = await tx
      .select({
        orderId: bookings.paymentOrderId,
        paymentId: bookings.paymentId,
        refundId: bookings.refundId,
        depositCents: bookings.depositCents,
      })
      .from(bookings)
      .where(eq(bookings.id, bookingId));
    return row;
  });
  if (!booking) usage("No such booking for that tenant.");
  if (!booking.orderId) usage("That booking has no Razorpay order yet (open its pay page first).");
  // The payment Checkout reported on the pay page (a real test payment), if there was one.
  const reported = await db.withTenant(tenant.id, async (tx) => {
    const [row] = await tx
      .select({ data: bookingEvents.data })
      .from(bookingEvents)
      .where(
        and(eq(bookingEvents.bookingId, bookingId), eq(bookingEvents.type, "payment_reported")),
      )
      .orderBy(desc(bookingEvents.createdAt))
      .limit(1);
    const id = row?.data.paymentId;
    return typeof id === "string" ? id : null;
  });
  const paymentId =
    flags.get("payment") ?? booking.paymentId ?? reported ?? `pay_test${Date.now().toString(36)}`;
  const event = buildEvent(type as TestEventType, {
    tenantId: tenant.id,
    bookingId,
    orderId: booking.orderId,
    paymentId,
    amountCents: booking.depositCents,
    refundId: flags.get("refund") ?? booking.refundId ?? undefined,
  });
  const signed = signedEvent(secret, event, flags.get("event-id"));
  const url = new URL("/api/razorpay/webhook", base);
  const res = await fetch(url, { method: "POST", headers: signed.headers, body: signed.body });
  console.log(
    `${type} for booking ${bookingId} (payment ${paymentId}, event ${signed.headers["x-razorpay-event-id"]}): ${res.status} ${await res.text()}`,
  );
  process.exitCode = res.ok ? 0 : 1;
} finally {
  await db.end();
}

async function sendSubscription(tenantId: string, id: string): Promise<void> {
  const row = await db.withTenant(tenantId, async (tx) => {
    const [r] = await tx.select().from(billingSubscriptions).where(eq(billingSubscriptions.id, id));
    return r;
  });
  if (!row) usage("No such subscription for that tenant.");
  const plan = flags.get("plan") ?? row.plan;
  const event = buildSubscriptionEvent(type!, {
    tenantId,
    subscriptionId: id,
    plan,
    planId: process.env[`RAZORPAY_PLAN_${plan.toUpperCase()}`] ?? "plan_unknown",
    status: flags.get("status"),
    hasScheduledChanges: flags.get("scheduled") === "yes",
  });
  if (flags.get("from-razorpay") === "yes") {
    const real = await call<Record<string, unknown>>(
      credentialsFrom(process.env),
      "GET",
      `/subscriptions/${encodeURIComponent(id)}`,
    );
    if (!real.ok) usage(`Razorpay: ${describe(real.error)}`);
    (event.payload as { subscription: { entity: unknown } }).subscription.entity = real.data;
    console.log(
      `Razorpay has it as ${String(real.data.status)}, plan ${String(real.data.plan_id)}.`,
    );
  }
  const signed = signedEvent(secret!, event, flags.get("event-id"));
  const res = await fetch(new URL("/api/razorpay/webhook", base), {
    method: "POST",
    headers: signed.headers,
    body: signed.body,
  });
  console.log(`${type} for ${id}: ${res.status} ${await res.text()}`);
  process.exitCode = res.ok ? 0 : 1;
}
