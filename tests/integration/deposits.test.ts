// Deposits through Razorpay, against real Postgres as the app role, with a
// fake provider standing in for Razorpay (no network). The webhook events are built and signed
// exactly as `pnpm webhook:send` builds them.
import { randomUUID } from "node:crypto";
import { and, eq, like } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import {
  bookingEvents,
  bookings,
  emailLog,
  paymentEvents,
  services,
  tenants,
} from "@/lib/db/schema";
import { cancelByBusiness } from "@/lib/booking/cancel";
import { cancelByToken } from "@/lib/booking/manage";
import { hashManageToken } from "@/lib/booking/tokens";
import { writeBookedEmails } from "@/lib/email/booking-emails";
import { expireHolds, expireHoldsInTenant } from "@/lib/jobs/expire-holds";
import {
  ensureOrder,
  refundDeposit,
  refundKeyFor,
  reportPayment,
  type DepositDeps,
} from "@/lib/payments/deposits";
import type { PaymentProvider } from "@/lib/payments/provider";
import {
  checkoutSignatureMatches,
  hmacHex,
  webhookSignatureMatches,
} from "@/lib/payments/signatures";
import { buildEvent, signedEvent, type TestEventType } from "@/lib/payments/test-events";
import { handleWebhook, type WebhookDeps } from "@/lib/payments/webhook";
import { bookPublic } from "@/lib/public/book";
import { payView } from "@/lib/public/pay-view";
import { adminDb, appDb, createMiniTenant, openAllHours, type MiniTenant } from "./helpers";

const PEPPER = "test-pepper-deposits-0123456789abcdef0123456789";
const KEY_SECRET = "fake_key_secret_for_tests_only";
const WEBHOOK_SECRET = "fake_webhook_secret_for_tests_only";
const NOW = new Date("2026-11-01T12:00:00Z");
const MIN = 60_000;

let admin: Database;
let app: Database;
let t: MiniTenant;
let slot = 0;

beforeAll(async () => {
  admin = adminDb();
  app = appDb(6);
  t = await createMiniTenant(admin, `deposits-${randomUUID().slice(0, 8)}`);
  await openAllHours(admin, t);
  await admin.withTenant(t.id, (tx) =>
    tx
      .update(tenants)
      .set({ email: "desk@deposits-test.example.com", cancellationWindowHours: 24 })
      .where(eq(tenants.id, t.id)),
  );
});
afterAll(async () => {
  await admin.withTenant(t.id, (tx) => tx.delete(tenants).where(eq(tenants.id, t.id)));
  await admin.withTenant(t.id, (tx) =>
    tx.delete(paymentEvents).where(like(paymentEvents.id, "evt_dep%")),
  );
  await app.end();
  await admin.end();
});

type Fake = PaymentProvider & {
  orders: Parameters<PaymentProvider["createOrder"]>[0][];
  refunds: Parameters<PaymentProvider["refund"]>[0][];
  refundFails: boolean;
};

function fakeProvider(): Fake {
  let n = 0;
  const fake: Fake = {
    keyId: "rzp_test_FAKE0000",
    orders: [],
    refunds: [],
    refundFails: false,
    async createOrder(input) {
      fake.orders.push(input);
      n += 1;
      return {
        ok: true,
        value: {
          orderId: `order_fake${n}${Date.now()}`,
          amountCents: input.amountCents,
          currency: input.currency,
        },
      };
    },
    async refund(input) {
      fake.refunds.push(input);
      if (fake.refundFails) {
        return { ok: false, error: { status: 0, code: "NETWORK_ERROR", description: "down" } };
      }
      return {
        ok: true,
        value: { refundId: `rfnd_fake${fake.refunds.length}`, status: "pending" },
      };
    },
    checkoutSignatureMatches: (o, p, s) => checkoutSignatureMatches(KEY_SECRET, o, p, s),
    webhookSignatureMatches: (b, s) => webhookSignatureMatches(WEBHOOK_SECRET, b, s),
  };
  return fake;
}

function depositDeps(provider: PaymentProvider): DepositDeps {
  return { provider, withTenant: app.withTenant };
}

function webhookDeps(
  provider: PaymentProvider,
  now = NOW,
  overrides: Partial<WebhookDeps> = {},
): WebhookDeps {
  return {
    ...depositDeps(provider),
    now: () => now,
    writeBookedEmails: (tx, tenantId, bookingId, at) =>
      writeBookedEmails(tx, tenantId, bookingId, {
        appUrl: "http://localhost:3200",
        config: { mode: "outbox" },
        now: at,
      }),
    deliver: async () => undefined,
    billing: null,
    ...overrides,
  };
}

/** A fresh slot each time, from two days ahead, inside working hours, so tests don't collide. */
function nextStart(): Date {
  slot += 1;
  return new Date(Date.UTC(2026, 10, 3 + Math.floor(slot / 6), 14 + (slot % 6), 0));
}

async function book(start = nextStart(), staff: 0 | 1 = 0, now = NOW, depositsOnline = true) {
  const r = await app.withTenant(t.id, (tx) =>
    bookPublic(tx, {
      tenantId: t.id,
      slot: { serviceId: t.serviceIds.deposit, staffId: t.staffIds[staff], start },
      details: {
        firstName: "Lena",
        lastName: "Ortiz",
        email: `lena-${randomUUID().slice(0, 6)}@example.com`,
        phone: null,
        note: null,
      },
      now,
      pepper: PEPPER,
      depositsOnline,
    }),
  );
  if (!r.ok) throw new Error(r.code);
  return { ...r, start, hash: hashManageToken(r.token, PEPPER) };
}

async function rowOf(id: string) {
  const [row] = await admin.withTenant(t.id, (tx) =>
    tx.select().from(bookings).where(eq(bookings.id, id)),
  );
  return row!;
}

async function eventsOf(id: string) {
  const rows = await admin.withTenant(t.id, (tx) =>
    tx.select().from(bookingEvents).where(eq(bookingEvents.bookingId, id)),
  );
  return rows.map((r) => r.type);
}

async function emailsOf(id: string) {
  return admin.withTenant(t.id, (tx) =>
    tx.select({ kind: emailLog.kind }).from(emailLog).where(eq(emailLog.bookingId, id)),
  );
}

let eventCounter = 0;
async function send(
  deps: WebhookDeps,
  type: TestEventType,
  b: { bookingId: string },
  extra: { paymentId?: string; eventId?: string; notes?: [] } = {},
) {
  const row = await rowOf(b.bookingId);
  eventCounter += 1;
  const eventId = extra.eventId ?? `evt_dep${eventCounter}${Date.now()}`;
  const event = buildEvent(type, {
    tenantId: t.id,
    bookingId: b.bookingId,
    orderId: row.paymentOrderId!,
    paymentId: extra.paymentId ?? row.paymentId ?? `pay_fake${eventCounter}${Date.now()}`,
    amountCents: row.depositCents,
    refundId: row.refundId ?? undefined,
    createdAt: Math.floor(NOW.getTime() / 1000),
    notes: extra.notes,
  });
  const signed = signedEvent(WEBHOOK_SECRET, event, eventId);
  const result = await handleWebhook(deps, signed.body, {
    signature: signed.headers["x-razorpay-signature"]!,
    eventId,
  });
  if (result.after) await result.after();
  return { ...result, eventId };
}

async function paid(provider = fakeProvider()) {
  const b = await book();
  await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
  const r = await send(webhookDeps(provider), "order.paid", b);
  expect(r.body.result).toBe("confirmed");
  return b;
}

describe("4.1 orders and Checkout", () => {
  it("holds a deposit booking for 30 minutes, and books at once when deposits are off", async () => {
    const b = await book();
    expect(b.status).toBe("pending_payment");
    expect(await rowOf(b.bookingId)).toMatchObject({
      status: "pending_payment",
      depositStatus: "pending",
      holdExpiresAt: new Date(NOW.getTime() + 30 * MIN),
    });
    expect(await emailsOf(b.bookingId)).toEqual([]);
    const off = await book(nextStart(), 0, NOW, false);
    expect(off.status).toBe("confirmed");
  });

  it("makes the order once, for the deposit stored with the booking, with Slatehour's notes", async () => {
    const provider = fakeProvider();
    const b = await book();
    // Changing the service now doesn't change what this booking owes.
    await admin.withTenant(t.id, (tx) =>
      tx.update(services).set({ depositCents: 3500 }).where(eq(services.id, t.serviceIds.deposit)),
    );
    try {
      const first = await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
      const again = await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
      expect(first).toMatchObject({ ok: true, amountCents: 2000 });
      expect(again).toEqual(first);
      expect(provider.orders).toHaveLength(1);
      expect(provider.orders[0]).toMatchObject({
        amountCents: 2000,
        currency: "USD",
        notes: { app: "slatehour", tenant_id: t.id, booking_id: b.bookingId },
      });
      expect(provider.orders[0]!.receipt.length).toBeLessThanOrEqual(40);
      expect((await rowOf(b.bookingId)).paymentOrderId).toBe(first.ok && first.orderId);
    } finally {
      await admin.withTenant(t.id, (tx) =>
        tx
          .update(services)
          .set({ depositCents: 2000 })
          .where(eq(services.id, t.serviceIds.deposit)),
      );
    }
  });

  it("makes no order once the hold has run out", async () => {
    const provider = fakeProvider();
    const b = await book();
    const late = new Date(NOW.getTime() + 31 * MIN);
    expect(await ensureOrder(depositDeps(provider), t.id, b.bookingId, late)).toEqual({
      ok: false,
      code: "NOT_PAYABLE",
    });
    expect(provider.orders).toHaveLength(0);
  });

  it("refuses a wrong Checkout signature; a right one never confirms the booking", async () => {
    const provider = fakeProvider();
    const b = await book();
    const order = await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
    if (!order.ok) throw new Error("no order");
    const paymentId = "pay_FAKE12345678";
    const wrong = hmacHex(KEY_SECRET, `order_someoneelse|${paymentId}`);
    expect(
      await reportPayment(
        depositDeps(provider),
        t.id,
        { bookingId: b.bookingId, paymentId, signature: wrong },
        NOW,
      ),
    ).toEqual({ ok: false, code: "BAD_SIGNATURE" });
    const right = hmacHex(KEY_SECRET, `${order.orderId}|${paymentId}`);
    expect(
      await reportPayment(
        depositDeps(provider),
        t.id,
        { bookingId: b.bookingId, paymentId, signature: right },
        NOW,
      ),
    ).toEqual({ ok: true });
    expect(await rowOf(b.bookingId)).toMatchObject({
      status: "pending_payment",
      depositStatus: "pending",
      paymentId: null,
    });
    expect(await eventsOf(b.bookingId)).toContain("payment_reported");
  });
});

describe("4.2 webhook", () => {
  it("refuses a missing or wrong signature with 400 and stores nothing", async () => {
    const provider = fakeProvider();
    const b = await book();
    await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
    const row = await rowOf(b.bookingId);
    const event = buildEvent("order.paid", {
      tenantId: t.id,
      bookingId: b.bookingId,
      orderId: row.paymentOrderId!,
      paymentId: "pay_FAKEunsigned1",
      amountCents: 2000,
    });
    const body = JSON.stringify(event);
    for (const signature of [null, "", hmacHex("another-secret", body), "zz"]) {
      const r = await handleWebhook(webhookDeps(provider), body, {
        signature,
        eventId: "evt_depunsigned",
      });
      expect(r.status).toBe(400);
    }
    const stored = await admin.withTenant(t.id, (tx) =>
      tx.select().from(paymentEvents).where(eq(paymentEvents.id, "evt_depunsigned")),
    );
    expect(stored).toEqual([]);
    expect((await rowOf(b.bookingId)).status).toBe("pending_payment");
  });

  it("answers 200 to another app's events on the same account and stores nothing", async () => {
    const provider = fakeProvider();
    const b = await book();
    await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
    const r = await send(webhookDeps(provider), "order.paid", b, { notes: [] });
    expect(r).toMatchObject({ status: 200, body: { result: "ignored: not slatehour" } });
    const stored = await admin.withTenant(t.id, (tx) =>
      tx.select().from(paymentEvents).where(eq(paymentEvents.id, r.eventId)),
    );
    expect(stored).toEqual([]);
    expect((await rowOf(b.bookingId)).status).toBe("pending_payment");
  });

  it("order.paid confirms and sends the emails; a replay changes nothing", async () => {
    const provider = fakeProvider();
    const b = await book();
    await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
    const first = await send(webhookDeps(provider), "order.paid", b, {
      paymentId: "pay_FAKEreplay01",
    });
    expect(first).toMatchObject({ status: 200, body: { result: "confirmed" } });
    const after = await rowOf(b.bookingId);
    expect(after).toMatchObject({
      status: "confirmed",
      depositStatus: "paid",
      paymentId: "pay_FAKEreplay01",
      holdExpiresAt: null,
    });
    const kinds = (await emailsOf(b.bookingId)).map((e) => e.kind).sort();
    expect(kinds).toEqual(["confirmed", "new_booking"]);
    const events = await eventsOf(b.bookingId);

    const replay = await send(webhookDeps(provider), "order.paid", b, {
      paymentId: "pay_FAKEreplay01",
      eventId: first.eventId,
    });
    expect(replay).toMatchObject({ status: 200, body: { result: "duplicate" } });
    expect(await rowOf(b.bookingId)).toEqual(after);
    expect(await emailsOf(b.bookingId)).toHaveLength(2);
    expect(await eventsOf(b.bookingId)).toEqual(events);
    const [stored] = await admin.withTenant(t.id, (tx) =>
      tx.select().from(paymentEvents).where(eq(paymentEvents.id, first.eventId)),
    );
    expect(stored).toMatchObject({ type: "order.paid", tenantId: t.id, error: null });
    expect(stored!.processedAt).not.toBeNull();
  });

  it("a handler that fails rolls back, records the error and leaves the event for the retry", async () => {
    const provider = fakeProvider();
    const b = await book();
    await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
    const broken = webhookDeps(provider, NOW, {
      writeBookedEmails: async () => {
        throw Object.assign(new Error("boom"), { code: "XX000" });
      },
    });
    const failed = await send(broken, "order.paid", b, { paymentId: "pay_FAKEretry001" });
    expect(failed.status).toBe(500);
    expect(await rowOf(b.bookingId)).toMatchObject({ status: "pending_payment", paymentId: null });
    const [stored] = await admin.withTenant(t.id, (tx) =>
      tx.select().from(paymentEvents).where(eq(paymentEvents.id, failed.eventId)),
    );
    expect(stored).toMatchObject({ error: "XX000", processedAt: null });

    const retried = await send(webhookDeps(provider), "order.paid", b, {
      paymentId: "pay_FAKEretry001",
      eventId: failed.eventId,
    });
    expect(retried).toMatchObject({ status: 200, body: { result: "confirmed" } });
    expect((await rowOf(b.bookingId)).status).toBe("confirmed");
  });

  it("payment.failed goes to the audit log only, before or after order.paid", async () => {
    const provider = fakeProvider();
    const b = await book();
    await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
    const r = await send(webhookDeps(provider), "payment.failed", b, {
      paymentId: "pay_FAKEfailed01",
    });
    expect(r.body.result).toBe("payment failure noted");
    expect(await rowOf(b.bookingId)).toMatchObject({
      status: "pending_payment",
      depositStatus: "pending",
    });
    expect(await eventsOf(b.bookingId)).toContain("payment_failed");
    await send(webhookDeps(provider), "order.paid", b, { paymentId: "pay_FAKEfailed02" });
    await send(webhookDeps(provider), "payment.failed", b, { paymentId: "pay_FAKEfailed01" });
    expect(await rowOf(b.bookingId)).toMatchObject({ status: "confirmed", depositStatus: "paid" });
  });
});

describe("4.3 late payments (F9.7)", () => {
  it("paid after the hold expired, with the time still free: confirms", async () => {
    const provider = fakeProvider();
    const b = await book();
    await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
    const later = new Date(NOW.getTime() + 45 * MIN);
    await app.withTenant(t.id, (tx) => expireHoldsInTenant(tx, later));
    expect((await rowOf(b.bookingId)).status).toBe("expired");
    const r = await send(webhookDeps(provider, later), "order.paid", b);
    expect(r.body.result).toBe("confirmed");
    expect(await rowOf(b.bookingId)).toMatchObject({ status: "confirmed", depositStatus: "paid" });
    expect(provider.refunds).toEqual([]);
  });

  it("paid after the hold expired, with the time gone: refunds in full and confirms nothing", async () => {
    const provider = fakeProvider();
    const b = await book();
    await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
    const later = new Date(NOW.getTime() + 45 * MIN);
    // Someone else books the same person at the same time once the hold has run out.
    const other = await book(b.start, 0, later, false);
    expect(other.status).toBe("confirmed");
    const r = await send(webhookDeps(provider, later), "order.paid", b, {
      paymentId: "pay_FAKElate0001",
    });
    expect(r.body.result).toBe("refund due (slot_taken)");
    expect(provider.refunds).toEqual([
      expect.objectContaining({
        paymentId: "pay_FAKElate0001",
        amountCents: 2000,
        idempotencyKey: refundKeyFor(b.bookingId),
      }),
    ]);
    expect(await rowOf(b.bookingId)).toMatchObject({
      status: "expired",
      depositStatus: "refunded",
      paymentId: "pay_FAKElate0001",
      refundId: "rfnd_fake1",
    });
    expect(await emailsOf(b.bookingId)).toEqual([]);
    const view = await app.withTenant(t.id, (tx) =>
      payView(tx, { tenantId: t.id, tokenHash: b.hash, bookingId: b.bookingId, now: later }),
    );
    expect(view?.state).toBe("refunded_taken");
    expect(view!.alternatives.length).toBeGreaterThan(0);
    expect(view!.alternatives.length).toBeLessThanOrEqual(3);
  });

  it("paid after a cancel: refunds", async () => {
    const provider = fakeProvider();
    const b = await book();
    await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
    await app.withTenant(t.id, (tx) =>
      cancelByBusiness(tx, { bookingId: b.bookingId, actor: "owner", now: NOW }),
    );
    const r = await send(webhookDeps(provider), "order.paid", b, { paymentId: "pay_FAKEcancel01" });
    expect(r.body.result).toBe("refund due (canceled)");
    expect(await rowOf(b.bookingId)).toMatchObject({
      status: "canceled",
      depositStatus: "refunded",
    });
    expect(provider.refunds).toHaveLength(1);
  });

  it("the expire-holds job retries a refund that failed, with the same key", async () => {
    const provider = fakeProvider();
    provider.refundFails = true;
    const b = await book();
    await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
    await app.withTenant(t.id, (tx) =>
      cancelByBusiness(tx, { bookingId: b.bookingId, actor: "owner", now: NOW }),
    );
    await send(webhookDeps(provider), "order.paid", b, { paymentId: "pay_FAKEjobretr1" });
    expect((await rowOf(b.bookingId)).depositStatus).toBe("refund_due");
    provider.refundFails = false;
    await expireHolds(
      NOW,
      { tenantIds: async () => [t.id], withTenant: app.withTenant },
      { provider },
    );
    expect((await rowOf(b.bookingId)).depositStatus).toBe("refunded");
    const keys = provider.refunds
      .filter((r) => r.paymentId === "pay_FAKEjobretr1")
      .map((r) => r.idempotencyKey);
    expect(keys).toEqual([refundKeyFor(b.bookingId), refundKeyFor(b.bookingId)]);
  });
});

describe("4.4 refunds on cancel", () => {
  it("an in-policy client cancel of a paid deposit asks for the refund (refund_due, then refunded)", async () => {
    const provider = fakeProvider();
    const b = await paid(provider);
    const r = await app.withTenant(t.id, (tx) =>
      cancelByToken(tx, { tokenHash: b.hash, now: NOW }),
    );
    expect(r).toEqual({ ok: true, bookingId: b.bookingId, refundDue: true });
    expect((await rowOf(b.bookingId)).depositStatus).toBe("refund_due");
    expect(await refundDeposit(depositDeps(provider), t.id, b.bookingId, NOW)).toEqual({
      ok: true,
      refundId: "rfnd_fake1",
    });
    expect(provider.refunds[0]).toMatchObject({
      amountCents: 2000,
      idempotencyKey: refundKeyFor(b.bookingId),
      notes: { app: "slatehour", booking_id: b.bookingId },
    });
    expect(await rowOf(b.bookingId)).toMatchObject({
      depositStatus: "refunded",
      refundId: "rfnd_fake1",
    });
    // Asking again does nothing: it's no longer due.
    expect(await refundDeposit(depositDeps(provider), t.id, b.bookingId, NOW)).toEqual({
      ok: false,
      code: "NOTHING_TO_REFUND",
    });
  });

  it("a failed refund request leaves refund_due; the next job run retries with the same key", async () => {
    const provider = fakeProvider();
    const b = await paid(provider);
    await app.withTenant(t.id, (tx) => cancelByToken(tx, { tokenHash: b.hash, now: NOW }));
    provider.refundFails = true;
    const r = await refundDeposit(depositDeps(provider), t.id, b.bookingId, NOW);
    expect(r).toMatchObject({ ok: false, code: "PROVIDER" });
    expect((await rowOf(b.bookingId)).depositStatus).toBe("refund_due");
    expect(await eventsOf(b.bookingId)).toContain("refund_request_failed");
    provider.refundFails = false;
    await expireHolds(
      NOW,
      { tenantIds: async () => [t.id], withTenant: app.withTenant },
      { provider },
    );
    expect((await rowOf(b.bookingId)).depositStatus).toBe("refunded");
    expect(provider.refunds.map((x) => x.idempotencyKey)).toEqual([
      refundKeyFor(b.bookingId),
      refundKeyFor(b.bookingId),
    ]);
  });

  it("refund.failed puts it back to refund_due; refund.processed may arrive first", async () => {
    const provider = fakeProvider();
    const b = await paid(provider);
    await app.withTenant(t.id, (tx) => cancelByToken(tx, { tokenHash: b.hash, now: NOW }));
    // refund.processed before our own request was recorded.
    const early = await send(webhookDeps(provider), "refund.processed", b);
    expect(early.body.result).toBe("refund processed");
    expect((await rowOf(b.bookingId)).depositStatus).toBe("refunded");
    const failed = await send(webhookDeps(provider), "refund.failed", b);
    expect(failed.body.result).toBe("refund due again");
    expect((await rowOf(b.bookingId)).depositStatus).toBe("refund_due");
  });

  it("a late cancel by the business keeps the deposit (forfeited) unless the owner refunds it", async () => {
    const late = (b: { start: Date }) => new Date(b.start.getTime() - 2 * 60 * MIN);
    const kept = await paid();
    const r1 = await app.withTenant(t.id, (tx) =>
      cancelByBusiness(tx, { bookingId: kept.bookingId, actor: "owner", now: late(kept) }),
    );
    expect(r1).toMatchObject({ ok: true, depositStatus: "forfeited", refundDue: false });
    expect(await rowOf(kept.bookingId)).toMatchObject({ status: "canceled", canceledBy: "owner" });

    const given = await paid();
    const r2 = await app.withTenant(t.id, (tx) =>
      cancelByBusiness(tx, {
        bookingId: given.bookingId,
        actor: "owner",
        now: late(given),
        refundLate: true,
      }),
    );
    expect(r2).toMatchObject({ ok: true, depositStatus: "refund_due", refundDue: true });

    const early = await paid();
    const r3 = await app.withTenant(t.id, (tx) =>
      cancelByBusiness(tx, { bookingId: early.bookingId, actor: "staff", now: NOW }),
    );
    expect(r3).toMatchObject({ ok: true, depositStatus: "refund_due" });
    expect(
      await app.withTenant(t.id, (tx) =>
        cancelByBusiness(tx, { bookingId: early.bookingId, actor: "owner", now: NOW }),
      ),
    ).toEqual({ ok: false, code: "NOT_ACTIVE" });
  });

  it("another tenant's booking is never touched by an event naming it under this tenant", async () => {
    const provider = fakeProvider();
    const b = await book();
    await ensureOrder(depositDeps(provider), t.id, b.bookingId, NOW);
    const otherTenant = randomUUID();
    const row = await rowOf(b.bookingId);
    const event = buildEvent("order.paid", {
      tenantId: otherTenant,
      bookingId: b.bookingId,
      orderId: row.paymentOrderId!,
      paymentId: "pay_FAKEcross001",
      amountCents: 2000,
    });
    const signed = signedEvent(WEBHOOK_SECRET, event, `evt_depcross${Date.now()}`);
    const r = await handleWebhook(webhookDeps(provider), signed.body, {
      signature: signed.headers["x-razorpay-signature"]!,
      eventId: signed.headers["x-razorpay-event-id"]!,
    });
    expect(r.body.result).toBe("no matching booking");
    expect((await rowOf(b.bookingId)).status).toBe("pending_payment");
    await admin.withTenant(t.id, (tx) =>
      tx.delete(paymentEvents).where(and(like(paymentEvents.id, "evt_depcross%"))),
    );
  });
});
