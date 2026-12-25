// PRD F16.2 and F16.9 against real Postgres as the app role: starting a subscription records it
// for its own business only, changes no plan, and Checkout's report is checked against our own
// subscription ID.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { billingConfig } from "@/lib/billing/config";
import {
  checkCheckoutReport,
  startSubscription,
  subscriptionIsLive,
  type BillingDeps,
} from "@/lib/billing/subscribe";
import type { Database } from "@/lib/db/client";
import { billingSubscriptions, tenants } from "@/lib/db/schema";
import type { BillingProvider } from "@/lib/payments/billing-provider";
import { hmacHex, subscriptionSignatureMatches } from "@/lib/payments/signatures";
import { adminDb, appDb, createMiniTenant, type MiniTenant } from "./helpers";

let admin: Database;
let app: Database;
let a: MiniTenant;
let b: MiniTenant;
const SECRET = "fake_key_secret";
const NOW = new Date("2026-05-20T12:00:00Z");
const config = billingConfig({
  BILLING_CURRENCY: "INR",
  BILLING_AMOUNT_STUDIO: 250_000,
  BILLING_AMOUNT_PRACTICE: 680_000,
  RAZORPAY_PLAN_STUDIO: "plan_Studio000001",
  RAZORPAY_PLAN_PRACTICE: "plan_Practice0001",
});

/** Subscriptions Razorpay says are paid. */
const paid = new Set<string>();
type Created = Parameters<BillingProvider["createSubscription"]>[0];
function deps(over: Partial<BillingDeps> = {}, fail = false): BillingDeps & { made: Created[] } {
  const made: Created[] = [];
  const refused = {
    ok: false as const,
    error: { status: 400, code: "BAD_REQUEST_ERROR", description: "no" },
  };
  const billing: BillingProvider = {
    keyId: "rzp_test_FAKE0000000",
    createSubscription: async (input) => {
      made.push(input);
      if (fail) return refused;
      return {
        ok: true,
        value: {
          id: `sub_${randomUUID().replaceAll("-", "").slice(0, 14)}`,
          planId: input.planId,
          status: "created",
          currentEnd: null,
          chargeAt: null,
          hasScheduledChanges: false,
          changeScheduledAt: null,
          paymentMethod: null,
          notes: input.notes,
        },
      };
    },
    getSubscription: async (id) =>
      paid.has(id)
        ? {
            ok: true,
            value: {
              id,
              planId: "plan_Studio000001",
              status: "active",
              currentEnd: null,
              chargeAt: null,
              hasScheduledChanges: false,
              changeScheduledAt: null,
              paymentMethod: "card",
              notes: {},
            },
          }
        : refused,
    changePlan: async () => refused,
    cancel: async () => refused,
    listInvoices: async () => refused,
    checkoutSignatureMatches: (sub, pay, sig) =>
      subscriptionSignatureMatches(SECRET, sub, pay, sig),
  };
  return { billing, config, withTenant: app.withTenant, now: () => NOW, made, ...over };
}

beforeAll(async () => {
  admin = adminDb();
  app = appDb(3);
  a = await createMiniTenant(admin, `bill-a-${randomUUID().slice(0, 8)}`, undefined, "starter");
  b = await createMiniTenant(admin, `bill-b-${randomUUID().slice(0, 8)}`, undefined, "starter");
});
afterAll(async () => {
  for (const t of [a, b]) {
    await admin.withTenant(t.id, (tx) => tx.delete(tenants).where(eq(tenants.id, t.id)));
  }
  await app.end();
  await admin.end();
});

const rows = (id: string) => app.withTenant(id, (tx) => tx.select().from(billingSubscriptions));

describe("starting a subscription", () => {
  it("creates it with the marker, records it, and changes no plan", async () => {
    const d = deps();
    const r = await startSubscription(d, { tenantId: a.id, plan: "studio" });
    expect(r).toMatchObject({ ok: true, keyId: "rzp_test_FAKE0000000" });
    expect(d.made).toEqual([
      {
        planId: "plan_Studio000001",
        totalCount: 120,
        notes: { app: "slatehour", tenant_id: a.id, plan: "studio" },
      },
    ]);
    const [row] = await rows(a.id);
    expect(row).toMatchObject({ plan: "studio", status: "created", replacesId: null });
    const [t] = await app.withTenant(a.id, (tx) => tx.select().from(tenants));
    expect(t).toMatchObject({
      plan: "starter",
      subscriptionStatus: "none",
      billingSubscriptionId: null,
    });
    expect(await app.withTenant(a.id, (tx) => subscriptionIsLive(tx, a.id, row!.id))).toBe(false);
  });

  it("offers the same unpaid subscription again within half an hour, and a new one after", async () => {
    const [row] = await rows(a.id);
    const soon = deps();
    const again = await startSubscription(soon, { tenantId: a.id, plan: "studio" });
    expect(again).toMatchObject({ ok: true, subscriptionId: row!.id });
    expect(soon.made).toHaveLength(0);
    const later = deps({ now: () => new Date(NOW.getTime() + 31 * 60_000) });
    await startSubscription(later, { tenantId: a.id, plan: "studio" });
    expect(later.made).toHaveLength(1);
  });

  it("stores nothing when Razorpay refuses", async () => {
    const before = (await rows(b.id)).length;
    const r = await startSubscription(deps({}, true), {
      tenantId: b.id,
      plan: "practice",
    });
    expect(r).toMatchObject({ ok: false, code: "PROVIDER" });
    expect(await rows(b.id)).toHaveLength(before);
  });

  it("keeps one business's subscriptions from another", async () => {
    const [mine] = await rows(a.id);
    expect(await rows(b.id)).toEqual([]);
    // B can't check a report on A's subscription, even with a good signature.
    const signature = hmacHex(SECRET, `pay_TEST000001|${mine!.id}`);
    const report = { subscriptionId: mine!.id, paymentId: "pay_TEST000001", signature };
    expect(await checkCheckoutReport(deps(), { tenantId: b.id, ...report })).toBe(false);
    expect(await checkCheckoutReport(deps(), { tenantId: a.id, ...report })).toBe(true);
    // B can't write a row for A.
    await expect(
      app.withTenant(b.id, (tx) =>
        tx
          .insert(billingSubscriptions)
          .values({ id: "sub_PLANTED0001", tenantId: a.id, plan: "studio" }),
      ),
    ).rejects.toThrow();
  });

  it("refuses a wrong signature and still changes no plan after a good one", async () => {
    const [mine] = await rows(a.id);
    const base = { tenantId: a.id, subscriptionId: mine!.id, paymentId: "pay_TEST000001" };
    expect(await checkCheckoutReport(deps(), { ...base, signature: "0".repeat(64) })).toBe(false);
    // Unless Razorpay itself says our subscription is paid. Still nothing changes, and B still
    // can't ask about A's.
    paid.add(mine!.id);
    expect(await checkCheckoutReport(deps(), { ...base, signature: "0".repeat(64) })).toBe(true);
    expect(
      await checkCheckoutReport(deps(), { ...base, tenantId: b.id, signature: "0".repeat(64) }),
    ).toBe(false);
    const [t] = await app.withTenant(a.id, (tx) => tx.select().from(tenants));
    expect(t).toMatchObject({ plan: "starter", subscriptionStatus: "none" });
  });
});
