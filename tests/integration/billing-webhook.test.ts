// PRD F16.7 to F16.11: against real Postgres as the app role: signed subscription
// events through the real webhook handler. Every event type, duplicates, events out of order, a
// replaced subscription, another app's events on the same account, and what a failed charge or
// a dropped plan does to online booking.
import { randomUUID } from "node:crypto";
import { eq, inArray, like } from "drizzle-orm";
import { billingConfig } from "@/lib/billing/config";
import type { BillingDeps } from "@/lib/billing/subscribe";
import type { Database } from "@/lib/db/client";
import {
  billingSubscriptions,
  bookings,
  paymentEvents,
  services,
  staff,
  tenants,
  workingHours,
} from "@/lib/db/schema";
import { saveService, saveStaff } from "@/lib/dashboard/catalog";
import type { SubscriptionInfo } from "@/lib/payments/billing-provider";
import type { PaymentProvider } from "@/lib/payments/provider";
import { webhookSignatureMatches } from "@/lib/payments/signatures";
import {
  buildSubscriptionEvent,
  signedEvent,
  type TestSubscription,
} from "@/lib/payments/test-events";
import { handleWebhook, type WebhookDeps } from "@/lib/payments/webhook";
import { bookPublic } from "@/lib/public/book";
import { loadBookingHome } from "@/lib/public/home";
import { adminDb, appDb, createMiniTenant, type MiniTenant } from "./helpers";

let admin: Database;
let app: Database;
let t: MiniTenant;
let other: MiniTenant;
const SECRET = "fake_webhook_secret";
const NOW = new Date("2026-05-20T12:00:00Z");
const T0 = Math.floor(NOW.getTime() / 1000);
const STUDIO = "plan_Studio000001";
const PRACTICE = "plan_Practice0001";
const config = billingConfig({
  BILLING_CURRENCY: "INR",
  BILLING_AMOUNT_STUDIO: 250_000,
  BILLING_AMOUNT_PRACTICE: 680_000,
  RAZORPAY_PLAN_STUDIO: STUDIO,
  RAZORPAY_PLAN_PRACTICE: PRACTICE,
});

const canceled: string[] = [];
let cancelFails = false;
const no = async () => ({
  ok: false as const,
  error: { status: 400, code: "BAD_REQUEST_ERROR", description: "no" },
});

function deps(now = NOW, billingOn = true): WebhookDeps {
  const billing: BillingDeps = {
    billing: {
      keyId: "rzp_test_FAKE0000",
      createSubscription: no,
      getSubscription: no,
      changePlan: no,
      listInvoices: no,
      cancel: async (id) => {
        canceled.push(id);
        if (cancelFails) return no();
        return { ok: true, value: { id, status: "cancelled" } as SubscriptionInfo };
      },
      checkoutSignatureMatches: () => false,
    },
    config,
    withTenant: app.withTenant,
    now: () => now,
  };
  return {
    provider: {
      webhookSignatureMatches: (b: string, s: string) => webhookSignatureMatches(SECRET, b, s),
    } as PaymentProvider,
    withTenant: app.withTenant,
    now: () => now,
    writeBookedEmails: async () => [],
    deliver: async () => undefined,
    billing: billingOn ? billing : null,
  };
}

let n = 0;
const eventId = () => `evt_bil${String((n += 1)).padStart(6, "0")}`;
const subId = () => `sub_T${randomUUID().replaceAll("-", "").slice(0, 13)}`;

/** Posts a signed event; also runs the after-commit work, as the route does. */
async function send(
  type: string,
  i: Partial<TestSubscription> & { subscriptionId: string },
  o: { id?: string; secret?: string; deps?: WebhookDeps } = {},
) {
  const event = buildSubscriptionEvent(type, {
    tenantId: t.id,
    plan: "studio",
    planId: STUDIO,
    createdAt: T0,
    ...i,
  });
  const signed = signedEvent(o.secret ?? SECRET, event, o.id ?? eventId());
  const r = await handleWebhook(o.deps ?? deps(), signed.body, {
    signature: signed.headers["x-razorpay-signature"]!,
    eventId: signed.headers["x-razorpay-event-id"]!,
  });
  await r.after?.();
  return r;
}

async function start(
  plan: "studio" | "practice" = "studio",
  o: { replaces?: string; at?: number; tenant?: MiniTenant } = {},
) {
  const id = subId();
  const tenant = o.tenant ?? t;
  await app.withTenant(tenant.id, (tx) =>
    tx.insert(billingSubscriptions).values({
      id,
      tenantId: tenant.id,
      plan,
      replacesId: o.replaces ?? null,
      createdAt: new Date((o.at ?? T0) * 1000),
    }),
  );
  return id;
}

const tenantRow = async (id = t.id) =>
  (await app.withTenant(id, (tx) => tx.select().from(tenants)))[0]!;
const subRow = async (id: string) =>
  (
    await app.withTenant(t.id, (tx) =>
      tx.select().from(billingSubscriptions).where(eq(billingSubscriptions.id, id)),
    )
  )[0]!;
const stored = async (id: string) =>
  (
    await admin.withTenant(t.id, (tx) =>
      tx.select().from(paymentEvents).where(eq(paymentEvents.id, id)),
    )
  )[0];

beforeAll(async () => {
  admin = adminDb();
  app = appDb(4);
  other = await createMiniTenant(admin, `bw-o-${randomUUID().slice(0, 8)}`, undefined, "starter");
});
beforeEach(async () => {
  t = await createMiniTenant(admin, `bw-${randomUUID().slice(0, 8)}`, undefined, "starter");
  await admin.withTenant(t.id, (tx) =>
    tx.insert(workingHours).values(
      [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
        tenantId: t.id,
        staffId: t.staffIds[0],
        weekday,
        startLocal: "09:00",
        endLocal: "18:00",
      })),
    ),
  );
  canceled.length = 0;
  cancelFails = false;
});
afterEach(async () => {
  await admin.withTenant(t.id, (tx) => tx.delete(tenants).where(eq(tenants.id, t.id)));
});
afterAll(async () => {
  await admin.withTenant(other.id, (tx) => tx.delete(tenants).where(eq(tenants.id, other.id)));
  await admin.withTenant(other.id, (tx) =>
    tx.delete(paymentEvents).where(like(paymentEvents.id, "evt_bil%")),
  );
  await app.end();
  await admin.end();
});

describe("each event type (F16.7, F16.8)", () => {
  it("activated makes the plan live; created and authenticated change nothing", async () => {
    const id = await start("practice");
    for (const status of ["created", "authenticated"]) {
      await send("subscription.updated", {
        subscriptionId: id,
        planId: PRACTICE,
        status,
        createdAt: T0 - 5,
      });
      expect(await tenantRow()).toMatchObject({ plan: "starter", subscriptionStatus: "none" });
    }
    const r = await send("subscription.activated", { subscriptionId: id, planId: PRACTICE });
    expect(r).toMatchObject({ status: 200, body: { result: "active, practice" } });
    expect(await tenantRow()).toMatchObject({
      plan: "practice",
      subscriptionStatus: "active",
      billingSubscriptionId: id,
      billingEventAt: NOW,
    });
    expect((await subRow(id)).currentEnd).toEqual(new Date((T0 + 30 * 86_400) * 1000));
  });

  it("charged alone is enough: activated may come later, or in the same second", async () => {
    const id = await start();
    await send("subscription.charged", { subscriptionId: id, createdAt: T0 + 1 });
    expect(await tenantRow()).toMatchObject({ plan: "studio", subscriptionStatus: "active" });
    const late = await send("subscription.activated", { subscriptionId: id, createdAt: T0 });
    expect(late.body.result).toBe("older event, nothing changed");
    expect(await tenantRow()).toMatchObject({ plan: "studio", subscriptionStatus: "active" });
  });

  it("updated moves the plan both ways, and keeps a downgrade that is still waiting", async () => {
    const id = await start();
    await send("subscription.activated", { subscriptionId: id });
    await send("subscription.updated", {
      subscriptionId: id,
      planId: PRACTICE,
      createdAt: T0 + 10,
    });
    expect((await tenantRow()).plan).toBe("practice");

    await app.withTenant(t.id, (tx) =>
      tx
        .update(billingSubscriptions)
        .set({ scheduledPlan: "studio" })
        .where(eq(billingSubscriptions.id, id)),
    );
    await send("subscription.updated", {
      subscriptionId: id,
      planId: PRACTICE,
      hasScheduledChanges: true,
      createdAt: T0 + 20,
    });
    expect((await tenantRow()).plan).toBe("practice");
    expect((await subRow(id)).scheduledPlan).toBe("studio");
    // The paid month ends: Razorpay charges the new plan.
    await send("subscription.charged", { subscriptionId: id, createdAt: T0 + 30 });
    expect((await tenantRow()).plan).toBe("studio");
    expect((await subRow(id)).scheduledPlan).toBeNull();
  });

  it("pending and halted are past due from the first failure; a charge clears it", async () => {
    const id = await start();
    await send("subscription.activated", { subscriptionId: id });
    await send("subscription.pending", { subscriptionId: id, createdAt: T0 + 100 });
    const since = new Date((T0 + 100) * 1000);
    expect(await tenantRow()).toMatchObject({
      plan: "studio",
      subscriptionStatus: "past_due",
      pastDueSince: since,
    });
    await send("subscription.halted", { subscriptionId: id, createdAt: T0 + 400 });
    expect(await tenantRow()).toMatchObject({
      subscriptionStatus: "past_due",
      pastDueSince: since,
    });
    await send("subscription.charged", { subscriptionId: id, createdAt: T0 + 500 });
    expect(await tenantRow()).toMatchObject({ subscriptionStatus: "active", pastDueSince: null });
  });

  it.each(["cancelled", "completed"])("%s moves the business to Starter", async (end) => {
    const id = await start();
    await send("subscription.activated", { subscriptionId: id });
    await send(`subscription.${end}`, { subscriptionId: id, createdAt: T0 + 10 });
    expect(await tenantRow()).toMatchObject({
      plan: "starter",
      subscriptionStatus: "canceled",
      pastDueSince: null,
    });
    // Ended is ended, even for an event that says otherwise.
    const r = await send("subscription.charged", { subscriptionId: id, createdAt: T0 + 20 });
    expect(r.body.result).toBe("already ended, nothing changed");
    expect((await tenantRow()).plan).toBe("starter");
  });

  it("other subscription events get a 200 and are not stored", async () => {
    const id = await start();
    const ev = eventId();
    const r = await send(
      "subscription.paused",
      { subscriptionId: id, status: "paused" },
      { id: ev },
    );
    expect(r).toMatchObject({ status: 200, body: { result: "ignored: event type" } });
    expect(await stored(ev)).toBeUndefined();
  });
});

describe("duplicates, order and signatures", () => {
  it("applies an event ID once", async () => {
    const id = await start();
    const ev = eventId();
    await send("subscription.activated", { subscriptionId: id }, { id: ev });
    await send("subscription.cancelled", { subscriptionId: id, createdAt: T0 + 5 });
    const again = await send("subscription.activated", { subscriptionId: id }, { id: ev });
    expect(again.body.result).toBe("duplicate");
    expect((await tenantRow()).plan).toBe("starter");
  });

  it("stores an older event and changes nothing", async () => {
    const id = await start();
    await send("subscription.activated", { subscriptionId: id });
    await send("subscription.charged", { subscriptionId: id, createdAt: T0 + 100 });
    const ev = eventId();
    const r = await send(
      "subscription.pending",
      { subscriptionId: id, createdAt: T0 + 50 },
      { id: ev },
    );
    expect(r).toMatchObject({ status: 200, body: { result: "older event, nothing changed" } });
    expect(await tenantRow()).toMatchObject({ subscriptionStatus: "active", pastDueSince: null });
    expect(await stored(ev)).toMatchObject({ tenantId: t.id, processedAt: NOW });
  });

  it("answers 400 to a wrong signature and stores nothing", async () => {
    const id = await start();
    const ev = eventId();
    const r = await send("subscription.activated", { subscriptionId: id }, { id: ev, secret: "x" });
    expect(r.status).toBe(400);
    expect(await stored(ev)).toBeUndefined();
    expect((await tenantRow()).plan).toBe("starter");
  });

  it("asks for a retry when the plans aren't set up on this server", async () => {
    const id = await start();
    const r = await send(
      "subscription.activated",
      { subscriptionId: id },
      { deps: deps(NOW, false) },
    );
    expect(r.status).toBe(500);
  });
});

describe("the same account and other businesses", () => {
  it("answers 200 to another app's subscription events and stores nothing", async () => {
    const mine = await start();
    const others: (Record<string, string> | [])[] = [
      { app: "another-app", tenant_id: t.id, plan: "pro" },
      { user_id: "u_123", plan: "pro_monthly" },
      [],
    ];
    for (const notes of others) {
      const ev = eventId();
      // Even with one of our own subscription IDs, no marker means not ours.
      const r = await send("subscription.cancelled", { subscriptionId: mine, notes }, { id: ev });
      expect(r).toMatchObject({ status: 200, body: { result: "ignored: not slatehour" } });
      expect(await stored(ev)).toBeUndefined();
    }
    expect((await subRow(mine)).status).toBe("created");
  });

  it("changes nothing for a subscription this business never started", async () => {
    const theirs = await start("practice", { tenant: other });
    const ev = eventId();
    const r = await send("subscription.activated", { subscriptionId: theirs }, { id: ev });
    expect(r).toMatchObject({ status: 200, body: { result: "no matching subscription" } });
    expect(await stored(ev)).toMatchObject({ tenantId: null });
    expect((await tenantRow()).plan).toBe("starter");
    expect((await tenantRow(other.id)).plan).toBe("starter");
  });
});

describe("a replaced subscription (F16.4)", () => {
  it("keeps the old plan until the new one is active, then cancels the old one once", async () => {
    const old = await start("studio", { at: T0 - 1000 });
    await send("subscription.activated", { subscriptionId: old });
    const next = await start("practice", { replaces: old, at: T0 + 50 });
    await send("subscription.updated", {
      subscriptionId: next,
      planId: PRACTICE,
      status: "authenticated",
      createdAt: T0 + 60,
    });
    expect(await tenantRow()).toMatchObject({ plan: "studio", billingSubscriptionId: old });
    expect(canceled).toEqual([]);

    await send("subscription.activated", {
      subscriptionId: next,
      planId: PRACTICE,
      createdAt: T0 + 70,
    });
    expect(await tenantRow()).toMatchObject({ plan: "practice", billingSubscriptionId: next });
    expect(canceled).toEqual([old]);
    // The old one's own last events arrive afterwards: the business stays on Practice.
    await send("subscription.cancelled", { subscriptionId: old, createdAt: T0 + 80 });
    await send("subscription.pending", { subscriptionId: old, createdAt: T0 + 90 });
    expect(await tenantRow()).toMatchObject({
      plan: "practice",
      subscriptionStatus: "active",
      billingSubscriptionId: next,
    });
    expect(canceled).toEqual([old]);
  });

  it("clears past due when another card's subscription starts", async () => {
    const old = await start("studio", { at: T0 - 1000 });
    await send("subscription.activated", { subscriptionId: old });
    await send("subscription.halted", { subscriptionId: old, createdAt: T0 + 10 });
    const next = await start("studio", { replaces: old, at: T0 + 20 });
    await send("subscription.charged", { subscriptionId: next, createdAt: T0 + 30 });
    expect(await tenantRow()).toMatchObject({
      subscriptionStatus: "active",
      pastDueSince: null,
      billingSubscriptionId: next,
    });
    expect(canceled).toEqual([old]);
  });

  it("tries the old one's cancellation again after a failure", async () => {
    const old = await start("studio", { at: T0 - 1000 });
    await send("subscription.activated", { subscriptionId: old });
    const next = await start("practice", { replaces: old, at: T0 + 1 });
    cancelFails = true;
    await send("subscription.activated", {
      subscriptionId: next,
      planId: PRACTICE,
      createdAt: T0 + 2,
    });
    cancelFails = false;
    await send("subscription.charged", {
      subscriptionId: next,
      planId: PRACTICE,
      createdAt: T0 + 3,
    });
    expect(canceled).toEqual([old, old]);
    expect((await subRow(old)).status).toBe("cancelled");
  });
});

describe("what it means for booking", () => {
  const details = (email: string) => ({
    firstName: "Lena",
    lastName: "Ortiz",
    email,
    phone: null,
    note: null,
  });
  const book = (now: Date, start: Date, serviceId = t.serviceIds.plain) =>
    app.withTenant(t.id, (tx) =>
      bookPublic(tx, {
        tenantId: t.id,
        slot: { serviceId, staffId: t.staffIds[0], start },
        details: details(`x-${randomUUID().slice(0, 6)}@example.com`),
        now,
        pepper: "test-pepper-test-pepper-test-pepper",
        depositsOnline: true,
      }),
    );

  it("past due: booking works for 7 days, then pauses, then comes back with a payment", async () => {
    const id = await start();
    await send("subscription.activated", { subscriptionId: id });
    await send("subscription.pending", { subscriptionId: id, createdAt: T0 });
    const day = (d: number) => new Date(NOW.getTime() + d * 86_400_000);
    const home = (now: Date) => app.withTenant(t.id, (tx) => loadBookingHome(tx, t.id, now));
    expect((await home(day(6.9)))!.paused).toBe(false);
    expect((await home(day(7)))!.paused).toBe(true);
    const at = new Date("2026-06-09T15:00:00Z");
    expect(await book(day(7), at)).toEqual({ ok: false, code: "PAUSED" });
    expect((await book(day(6), at)).ok).toBe(true);
    await send("subscription.charged", { subscriptionId: id, createdAt: T0 + 8 * 86_400 });
    expect((await home(day(9)))!.paused).toBe(false);
  });

  it("dropping to Starter: no deposit is taken, the saved deposit stays, nobody is removed", async () => {
    const id = await start();
    await send("subscription.activated", { subscriptionId: id });
    await send("subscription.cancelled", { subscriptionId: id, createdAt: T0 + 1 });

    const home = await app.withTenant(t.id, (tx) => loadBookingHome(tx, t.id, NOW));
    expect(home!.services.every((s) => s.depositCents === 0)).toBe(true);
    const booked = await book(NOW, new Date("2026-06-10T15:00:00Z"), t.serviceIds.deposit);
    expect(booked).toMatchObject({ ok: true, status: "confirmed" });
    const [b] = await app.withTenant(t.id, (tx) =>
      tx
        .select()
        .from(bookings)
        .where(inArray(bookings.id, booked.ok ? [booked.bookingId] : [])),
    );
    expect(b).toMatchObject({ depositCents: 0, depositStatus: "none" });

    // Editing the service on Starter keeps its deposit for a later upgrade.
    await app.withTenant(t.id, (tx) =>
      saveService(tx, {
        tenantId: t.id,
        id: t.serviceIds.deposit,
        depositsAllowed: false,
        value: {
          name: "With deposit",
          description: "",
          category: "Test",
          durationMin: 60,
          priceCents: 9000,
          depositCents: 0,
          bufferBeforeMin: 0,
          bufferAfterMin: 0,
          active: true,
          sortOrder: 1,
        },
      }),
    );
    const [service] = await app.withTenant(t.id, (tx) =>
      tx.select().from(services).where(eq(services.id, t.serviceIds.deposit)),
    );
    expect(service).toMatchObject({ priceCents: 9000, depositCents: 2000 });

    // Both people keep working; a third can't be added, and one already on can still be edited.
    const people = await app.withTenant(t.id, (tx) => tx.select().from(staff));
    expect(people.filter((p) => p.active)).toHaveLength(2);
    const value = {
      displayName: "Cy",
      credentials: null,
      bio: "",
      initials: "C",
      active: true,
      sortOrder: 3,
      serviceIds: [],
    };
    const save = (sid: string | null) =>
      app.withTenant(t.id, (tx) => saveStaff(tx, { tenantId: t.id, id: sid, value }));
    expect(await save(null)).toEqual({ ok: false, code: "PLAN_LIMIT", limit: 1 });
    expect((await save(t.staffIds[1])).ok).toBe(true);
  });
});
