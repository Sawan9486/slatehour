// PRD F16.3 to F16.6: against real Postgres as the app role, with a fake Razorpay:
// changing plan, a refusal that leads to a new subscription, canceling, and invoices. None of it
// changes the business's plan: only webhooks do.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { billingConfig } from "@/lib/billing/config";
import { billingOverview, cancelPlan, changePlan, listInvoices } from "@/lib/billing/manage";
import { startSubscription, type BillingDeps } from "@/lib/billing/subscribe";
import type { Database } from "@/lib/db/client";
import { billingSubscriptions, tenants } from "@/lib/db/schema";
import type { BillingProvider, SubscriptionInfo } from "@/lib/payments/billing-provider";
import type { ProviderError } from "@/lib/payments/provider";
import { adminDb, appDb, createMiniTenant, type MiniTenant } from "./helpers";

let admin: Database;
let app: Database;
let t: MiniTenant;
let other: MiniTenant;
const NOW = new Date("2026-05-20T12:00:00Z");
const END = new Date("2026-06-14T12:00:00Z");
const STUDIO = "plan_Studio000001";
const PRACTICE = "plan_Practice0001";

const err = (description: string, status = 400): ProviderError => ({
  status,
  code: "BAD_REQUEST_ERROR",
  description,
});
type Calls = unknown[][];

function deps(over: { change?: ProviderError; cancel?: ProviderError; invoices?: boolean } = {}) {
  const calls: Calls = [];
  const info = (id: string, more: Partial<SubscriptionInfo> = {}): SubscriptionInfo => ({
    id,
    planId: STUDIO,
    status: "active",
    currentEnd: END,
    chargeAt: END,
    hasScheduledChanges: false,
    changeScheduledAt: null,
    paymentMethod: "card",
    notes: {},
    ...more,
  });
  const billing: BillingProvider = {
    keyId: "rzp_test_FAKE0000",
    createSubscription: async (i) => {
      calls.push(["create", i.planId, i.notes.replaces ?? null]);
      return {
        ok: true,
        value: info(`sub_N${randomUUID().replaceAll("-", "").slice(0, 13)}`, { status: "created" }),
      };
    },
    getSubscription: async (id) => ({ ok: true, value: info(id) }),
    changePlan: async (id, planId, when) => {
      calls.push(["change", id, planId, when]);
      return over.change
        ? { ok: false, error: over.change }
        : { ok: true, value: info(id, { changeScheduledAt: when === "cycle_end" ? END : null }) };
    },
    cancel: async (id, atCycleEnd) => {
      calls.push(["cancel", id, atCycleEnd]);
      return over.cancel && atCycleEnd
        ? { ok: false, error: over.cancel }
        : { ok: true, value: info(id) };
    },
    listInvoices: async (id) => {
      calls.push(["invoices", id]);
      if (over.invoices === false) return { ok: false, error: err("down", 502) };
      const at = id.endsWith("OLD") ? new Date("2026-04-01T00:00:00Z") : NOW;
      return {
        ok: true,
        value: [
          {
            id: `inv_${id}`,
            amount: 250_000,
            amountPaid: 250_000,
            currency: "INR",
            status: "paid",
            issuedAt: at,
            paidAt: at,
            billingStart: at,
            billingEnd: END,
            shortUrl: null,
          },
        ],
      };
    },
    checkoutSignatureMatches: () => false,
  };
  const d: BillingDeps = {
    billing,
    config: billingConfig({
      BILLING_CURRENCY: "INR",
      BILLING_AMOUNT_STUDIO: 250_000,
      BILLING_AMOUNT_PRACTICE: 680_000,
      RAZORPAY_PLAN_STUDIO: STUDIO,
      RAZORPAY_PLAN_PRACTICE: PRACTICE,
    }),
    withTenant: app.withTenant,
    now: () => NOW,
  };
  return { d, calls };
}

/** Puts the business on a live subscription, as webhooks would have. */
async function live(
  plan: "studio" | "practice",
  o: { status?: "active" | "past_due"; suffix?: string; tenant?: MiniTenant } = {},
) {
  const tenant = o.tenant ?? t;
  const id = `sub_L${randomUUID().replaceAll("-", "").slice(0, 10)}${o.suffix ?? ""}`;
  await app.withTenant(tenant.id, async (tx) => {
    await tx.insert(billingSubscriptions).values({
      id,
      tenantId: tenant.id,
      plan,
      status: o.status === "past_due" ? "halted" : "active",
      currentEnd: END,
      chargeAt: END,
      createdAt: new Date("2026-05-14T12:00:00Z"),
    });
    await tx
      .update(tenants)
      .set({
        plan,
        subscriptionStatus: o.status ?? "active",
        billingSubscriptionId: id,
        pastDueSince: o.status === "past_due" ? NOW : null,
      })
      .where(eq(tenants.id, tenant.id));
  });
  return id;
}
const overview = () => app.withTenant(t.id, (tx) => billingOverview(tx, t.id));

beforeAll(async () => {
  admin = adminDb();
  app = appDb(3);
  other = await createMiniTenant(admin, `bm-o-${randomUUID().slice(0, 8)}`, undefined, "starter");
});
beforeEach(async () => {
  t = await createMiniTenant(admin, `bm-${randomUUID().slice(0, 8)}`, undefined, "starter");
});
afterEach(async () => {
  await admin.withTenant(t.id, (tx) => tx.delete(tenants).where(eq(tenants.id, t.id)));
});
afterAll(async () => {
  await admin.withTenant(other.id, (tx) => tx.delete(tenants).where(eq(tenants.id, other.id)));
  await app.end();
  await admin.end();
});

describe("change plan (F16.4)", () => {
  it("upgrades now, and leaves the plan to the webhook", async () => {
    const id = await live("studio");
    const { d, calls } = deps();
    expect(await changePlan(d, { tenantId: t.id, plan: "practice" })).toEqual({
      ok: true,
      when: "now",
      at: null,
    });
    expect(calls).toEqual([["change", id, PRACTICE, "now"]]);
    expect(await overview()).toMatchObject({ plan: "studio", current: { scheduledPlan: null } });
  });

  it("downgrades at the end of the paid month, once", async () => {
    const id = await live("practice");
    const { d, calls } = deps();
    expect(await changePlan(d, { tenantId: t.id, plan: "studio" })).toEqual({
      ok: true,
      when: "cycle_end",
      at: END,
    });
    expect(await overview()).toMatchObject({
      plan: "practice",
      current: { scheduledPlan: "studio" },
    });
    expect(await changePlan(d, { tenantId: t.id, plan: "studio" })).toMatchObject({
      code: "NOT_POSSIBLE",
    });
    expect(calls).toEqual([["change", id, STUDIO, "cycle_end"]]);
  });

  it("offers a new subscription when Razorpay refuses; the old one stays until it's active", async () => {
    const id = await live("studio");
    const { d, calls } = deps({
      change: err("subscriptions cannot be updated when payment mode is UPI"),
    });
    expect(await changePlan(d, { tenantId: t.id, plan: "practice" })).toEqual({
      ok: false,
      code: "UPDATE_REFUSED",
      message: "Razorpay can't change a subscription paid by UPI.",
    });
    const started = await startSubscription(d, { tenantId: t.id, plan: "practice" });
    expect(started.ok).toBe(true);
    // Named as the replacement by the server; nothing canceled, nothing changed.
    expect(calls).toEqual([
      ["change", id, PRACTICE, "now"],
      ["create", PRACTICE, id],
    ]);
    expect(await overview()).toMatchObject({ plan: "studio", status: "active", current: { id } });
  });

  it.each([
    ["Can't update subscription immediately when card mandate is applicable", /Indian card/],
    [
      "Only offers can be updated for subscriptions when payment mode is domestic card.",
      /Indian card/,
    ],
    ["subscriptions cannot be updated when payment mode is emandate", /bank mandate/],
    [
      "Can't update Subscription when Subscription is not in Authenticated or Active state",
      /up to date/,
    ],
    ["Something new", /wouldn't change/],
  ])("says why: %s", async (description, message) => {
    await live("studio");
    const r = await changePlan(deps({ change: err(description) }).d, {
      tenantId: t.id,
      plan: "practice",
    });
    expect(r).toMatchObject({ ok: false, code: "UPDATE_REFUSED" });
    expect(r.ok ? "" : r.message).toMatch(message);
  });

  it.each([
    ["no answer", err("unreachable", 0), /couldn't be reached/],
    ["a server error", err("oops", 502), /couldn't be reached/],
    [
      "a lock",
      err("Request failed because another subscription operation is in progress."),
      /still working/,
    ],
  ])("%s is worth trying again, not a refusal", async (_n, change, message) => {
    await live("studio");
    const r = await changePlan(deps({ change }).d, { tenantId: t.id, plan: "practice" });
    expect(r).toMatchObject({ ok: false, code: "PROVIDER" });
    expect(r.ok ? "" : r.message).toMatch(message);
  });

  it("won't charge twice for the same plan, but takes another card when past due (F16.6)", async () => {
    const id = await live("studio");
    const { d } = deps();
    expect(await startSubscription(d, { tenantId: t.id, plan: "studio" })).toMatchObject({
      ok: false,
      code: "SAME_PLAN",
    });
    await app.withTenant(t.id, (tx) =>
      tx
        .update(tenants)
        .set({ subscriptionStatus: "past_due", pastDueSince: NOW })
        .where(eq(tenants.id, t.id)),
    );
    const again = deps();
    expect((await startSubscription(again.d, { tenantId: t.id, plan: "studio" })).ok).toBe(true);
    expect(again.calls).toEqual([["create", STUDIO, id]]);
  });
});

describe("cancel (F16.5)", () => {
  it("cancels at the end of the paid month and keeps the plan until then", async () => {
    const id = await live("studio");
    const { d, calls } = deps();
    expect(await cancelPlan(d, t.id)).toEqual({ ok: true, until: END });
    expect(calls).toEqual([["cancel", id, true]]);
    expect(await overview()).toMatchObject({
      plan: "studio",
      status: "active",
      current: { cancelAtPeriodEnd: true },
    });
    expect(await cancelPlan(d, t.id)).toMatchObject({ ok: false, code: "NOT_POSSIBLE" });
  });

  it("cancels at once when no paid month is running", async () => {
    const id = await live("studio", { status: "past_due" });
    const { d, calls } = deps({
      cancel: err("Subscription cannot be cancelled since no billing cycle is going on."),
    });
    expect(await cancelPlan(d, t.id)).toEqual({ ok: true, until: null });
    expect(calls).toEqual([
      ["cancel", id, true],
      ["cancel", id, false],
    ]);
  });

  it("changes nothing when Razorpay doesn't answer", async () => {
    await live("studio");
    const r = await cancelPlan(deps({ cancel: err("unreachable", 0) }).d, t.id);
    expect(r).toMatchObject({ ok: false, code: "PROVIDER" });
    expect((await overview()).current?.cancelAtPeriodEnd).toBe(false);
  });
});

describe("invoices (F16.3)", () => {
  it("asks only about this business's own paid subscriptions, newest first", async () => {
    const theirs = await live("practice", { tenant: other });
    const old = await live("studio", { suffix: "OLD" });
    const now = await live("studio", { suffix: "NEW" });
    await app.withTenant(t.id, (tx) =>
      tx
        .insert(billingSubscriptions)
        .values({ id: "sub_UNPAID00001", tenantId: t.id, plan: "studio" }),
    );
    const { d, calls } = deps();
    const list = await listInvoices(d, t.id);
    expect(list!.map((i) => i.id)).toEqual([`inv_${now}`, `inv_${old}`]);
    expect(calls.map((c) => c[1]).sort()).toEqual([now, old].sort());
    expect(calls.flat()).not.toContain(theirs);
  });
  it("is null, not empty, when Razorpay doesn't answer", async () => {
    await live("studio");
    expect(await listInvoices(deps({ invoices: false }).d, t.id)).toBeNull();
  });
});
