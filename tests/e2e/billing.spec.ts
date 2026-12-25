// Billing in a real browser: change plan (now, later, refused), cancel at the end of the month,
// invoices, and another card when past due. Subscribing in a stubbed Checkout changes the plan only
// when the signed webhook arrives; a failed charge shows the banner, then pauses online
// booking after 7 days, and a payment brings it back. Juniper Row is put back after each test.
// Also the rate card in USD list prices with the real rupee test bill
// beside each button, no hint of real money, the heading rule, and the page closed to staff.
import { createHmac } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import pg from "pg";
import { createDatabase, type Database } from "../../src/lib/db/client";
import { tenantPublicBySlug } from "../../src/lib/db/lookup";
import { billingSubscriptions, tenants } from "../../src/lib/db/schema";
import {
  buildSubscriptionEvent,
  signedEvent,
  type TestSubscription,
} from "../../src/lib/payments/test-events";
import { testDatabaseUrls } from "../test-database";
import { seriousViolations } from "./axe";
import { FAKE_KEYS } from "./fake-razorpay";
import { HEADING_WIDTHS, loneLastWords } from "./headings";

const BASE = "/dashboard/juniper-row";

let db: Database;
let tenantId = "";
test.beforeAll(async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  tenantId = (await tenantPublicBySlug(pool, "juniper-row"))!.id;
  await pool.end();
  db = createDatabase(testDatabaseUrls().adminUrl, { max: 1 });
});
test.afterEach(async () => {
  await db.withTenant(tenantId, async (tx) => {
    await tx.delete(billingSubscriptions).where(eq(billingSubscriptions.tenantId, tenantId));
    await tx
      .update(tenants)
      .set({
        plan: "studio",
        subscriptionStatus: "active",
        billingSubscriptionId: null,
        billingEventAt: null,
        pastDueSince: null,
      })
      .where(eq(tenants.id, tenantId));
  });
});
test.afterAll(async () => {
  await db.end();
});

const PLAN_IDS = {
  studio: FAKE_KEYS.RAZORPAY_PLAN_STUDIO,
  practice: FAKE_KEYS.RAZORPAY_PLAN_PRACTICE,
};
const daysAgo = (n: number) => Math.floor(Date.now() / 1000) - n * 86_400;

/** Posts a signed subscription event to the app, as Razorpay would. */
async function razorpaySends(
  request: APIRequestContext,
  type: string,
  i: Omit<TestSubscription, "tenantId" | "planId" | "plan"> & { plan: "studio" | "practice" },
) {
  const signed = signedEvent(
    FAKE_KEYS.RAZORPAY_WEBHOOK_SECRET,
    buildSubscriptionEvent(type, { ...i, tenantId, planId: PLAN_IDS[i.plan] }),
  );
  const res = await request.post("/api/razorpay/webhook", {
    headers: signed.headers,
    data: signed.body,
  });
  expect(res.status()).toBe(200);
  return (await res.json()) as { result: string };
}

/** A subscription this business already has, active since `days` ago. */
async function subscribed(
  request: APIRequestContext,
  plan: "studio" | "practice" = "studio",
  days = 10,
  prefix = "sub_E2Eseed",
) {
  const id = `${prefix}${Date.now().toString(36)}`;
  await db.withTenant(tenantId, (tx) =>
    tx
      .insert(billingSubscriptions)
      .values({ id, tenantId, plan, createdAt: new Date(daysAgo(days) * 1000) }),
  );
  await razorpaySends(request, "subscription.activated", {
    subscriptionId: id,
    plan,
    createdAt: daysAgo(days),
    currentEnd: daysAgo(days - 30),
  });
  return id;
}

/** Checkout that pays at once, with a signature made as Razorpay makes it. Never the real one. */
async function stubCheckout(page: Page) {
  await page.exposeFunction("__sign", (sub: string, pay: string) =>
    createHmac("sha256", FAKE_KEYS.RAZORPAY_KEY_SECRET).update(`${pay}|${sub}`).digest("hex"),
  );
  await page.addInitScript(() => {
    type Options = { subscription_id: string; handler: (r: Record<string, string>) => void };
    const w = window as unknown as {
      Razorpay: unknown;
      __sign: (s: string, p: string) => Promise<string>;
      __options?: Options;
    };
    w.Razorpay = class {
      private o: Options;
      constructor(o: Options) {
        this.o = o;
        w.__options = o;
      }
      on() {}
      open() {
        const pay = `pay_E2E${Date.now()}`;
        void w.__sign(this.o.subscription_id, pay).then((sig) =>
          this.o.handler({
            razorpay_payment_id: pay,
            razorpay_subscription_id: this.o.subscription_id,
            razorpay_signature: sig,
          }),
        );
      }
    };
  });
}

let ipCounter = 60;
async function signIn(page: Page, who: RegExp, next: string) {
  ipCounter += 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.113.${ipCounter}` });
  await page.goto(`/signin?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: who }).click();
  await page.waitForURL((url) => url.pathname.startsWith(BASE));
}

test("the rate card shows dollars as list prices and rupees as the test bill", async ({ page }) => {
  await signIn(page, /Sign in as Dana/, `${BASE}/billing`);
  await expect(page.getByText("You’re on Studio.")).toBeVisible();
  const plans = page.getByRole("list", { name: "Plans" });
  await expect(plans).toContainText("$29 a month");
  await expect(plans).toContainText("$79 a month");
  const button = page.getByRole("button", { name: "Subscribe to Practice" });
  await expect(button).toHaveAccessibleDescription("Test checkout bills ₹6,800 a month.");
  await expect(page.getByText(/the test bill is in Indian rupees/)).toBeVisible();
  await expect(page.getByText(/No real money is taken/)).toBeVisible();
  // The rupee amounts never appear as dollars.
  expect(await page.locator("main").innerText()).not.toMatch(/\$\s?(2,500|6,800)/);
  for (const width of HEADING_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect(await loneLastWords(page), `${width}px`).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `${width}px scrolls sideways`,
    ).toBe(true);
  }
  expect(await seriousViolations(page)).toEqual([]);
});

test("staff can't open Billing", async ({ page }) => {
  await signIn(page, /Sign in as Marisol/, `${BASE}/hours`);
  await expect(page.getByRole("link", { name: "Billing" })).toHaveCount(0);
  const res = await page.goto(`${BASE}/billing`);
  expect(res?.status()).toBe(404);
});

test("subscribing changes the plan only when Razorpay's webhook says so", async ({
  page,
  request,
}) => {
  await stubCheckout(page);
  await signIn(page, /Sign in as Dana/, `${BASE}/billing`);
  await page.getByRole("button", { name: "Subscribe to Practice" }).click();
  await expect(page.getByText("Confirming with Razorpay…")).toBeVisible();
  const options = (await page.evaluate(
    () => (window as unknown as { __options: unknown }).__options,
  )) as Record<string, unknown>;
  expect(options).toMatchObject({
    key: FAKE_KEYS.RAZORPAY_KEY_ID,
    prefill: { email: "owner@example.com", contact: "+15125550123" },
    notes: { app: "slatehour" },
  });
  const subscriptionId = String(options.subscription_id);
  // Paid and signed, but still on Studio.
  await page.waitForTimeout(2500);
  await expect(page.getByText("You\u2019re on Studio.")).toBeVisible();

  const r = await razorpaySends(request, "subscription.activated", {
    subscriptionId,
    plan: "practice",
  });
  expect(r.result).toBe("active, practice");
  await expect(page.getByText(/You\u2019re on Practice/)).toBeVisible({ timeout: 10_000 });
});

test("a failed charge shows the banner to owner and staff; booking still works", async ({
  page,
  request,
}) => {
  const id = await subscribed(request);
  await razorpaySends(request, "subscription.pending", {
    subscriptionId: id,
    plan: "studio",
    createdAt: daysAgo(2),
  });
  await signIn(page, /Sign in as Dana/, `${BASE}/calendar`);
  const banner = page.getByRole("alert", { name: "Payment problem" });
  await expect(banner).toContainText("The last plan payment didn\u2019t go through");
  await expect(banner.getByRole("link", { name: "Pay with another card" })).toHaveAttribute(
    "href",
    `${BASE}/billing`,
  );
  expect(await seriousViolations(page)).toEqual([]);

  await page.context().clearCookies();
  await signIn(page, /Sign in as Marisol/, `${BASE}/calendar`);
  await expect(banner).toContainText("The owner can fix this on the Billing page.");
  await expect(banner.getByRole("link")).toHaveCount(0);

  await page.goto("/b/juniper-row");
  await expect(page.getByRole("link", { name: /Men's cut/ })).toBeVisible();
});

test("after 7 days online booking pauses everywhere, and a payment brings it back", async ({
  page,
  request,
}) => {
  await page.goto("/b/juniper-row");
  const service = (await page.getByRole("link", { name: /Men's cut/ }).getAttribute("href"))!;
  const id = await subscribed(request, "studio", 20);
  await razorpaySends(request, "subscription.halted", {
    subscriptionId: id,
    plan: "studio",
    createdAt: daysAgo(8),
  });
  for (const path of ["/b/juniper-row", service]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Online booking is paused" })).toBeVisible();
    await expect(page.getByRole("status").getByRole("link")).toHaveAttribute("href", /^tel:\+1512/);
    for (const width of HEADING_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      expect(await loneLastWords(page), `${path} at ${width}px`).toEqual([]);
    }
    expect(await seriousViolations(page)).toEqual([]);
  }
  await page.goto("/b/juniper-row");
  // Prices still show; nothing leads to booking.
  await expect(page.getByText("Men's cut", { exact: true })).toBeVisible();
  await expect(page.locator('a[href*="/book/"]')).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, /Sign in as Dana/, BASE);
  await expect(page.getByRole("alert", { name: "Booking paused" })).toContainText(
    "Online booking is paused because the plan hasn\u2019t been paid",
  );

  await razorpaySends(request, "subscription.charged", { subscriptionId: id, plan: "studio" });
  await page.goto(service);
  await expect(page.getByRole("heading", { level: 1, name: "Choose a time" })).toBeVisible();
  await page.goto(BASE);
  await expect(page.getByRole("alert", { name: "Booking paused" })).toHaveCount(0);
});

/** What the app asked the fake Razorpay to do to one subscription. */
async function asked(id: string) {
  const res = await fetch(`${new URL(FAKE_KEYS.RAZORPAY_API_URL).origin}/__calls`);
  const calls = (await res.json()) as { method: string; id: string; body: unknown }[];
  return calls.filter((c) => c.id === id).map((c) => [c.method, c.body]);
}
const soon = { timeout: 12_000 };

test("an upgrade is asked for now and shows once the webhook arrives; invoices are in rupees", async ({
  page,
  request,
}) => {
  const id = await subscribed(request);
  await signIn(page, /Sign in as Dana/, `${BASE}/billing`);
  const plan = page.getByRole("region", { name: "Your plan" });
  await expect(plan).toContainText("Active");
  await expect(plan).toContainText(/₹2,500 on \w+ \d+, \d{4}, test mode/);
  const invoices = page.getByRole("region", { name: "Invoices" }).first();
  await expect(invoices.getByRole("cell", { name: "₹2,500" })).toBeVisible();
  await expect(invoices.getByRole("link", { name: /^View the invoice of/ })).toHaveAttribute(
    "href",
    "https://rzp.io/i/e2eFake",
  );
  for (const width of HEADING_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect(await loneLastWords(page), `${width}px`).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `${width}px scrolls sideways`,
    ).toBe(true);
    expect(await seriousViolations(page)).toEqual([]);
  }

  await page.getByRole("button", { name: "Upgrade to Practice" }).click();
  const dialog = page.getByRole("dialog", { name: "Upgrade to Practice?" });
  await expect(dialog).toContainText("₹6,800 a month");
  expect(await seriousViolations(page)).toEqual([]);
  await dialog.getByRole("button", { name: "Upgrade to Practice" }).click();
  await expect(page.getByText("Changing to Practice.", { exact: false })).toBeVisible();
  expect(await asked(id)).toEqual([
    ["PATCH", { plan_id: PLAN_IDS.practice, schedule_change_at: "now", customer_notify: false }],
  ]);
  await expect(page.getByText("You\u2019re on Studio.")).toBeVisible();
  await razorpaySends(request, "subscription.updated", { subscriptionId: id, plan: "practice" });
  await expect(page.getByText("You\u2019re on Practice.")).toBeVisible(soon);
});

test("a downgrade waits for the end of the paid month", async ({ page, request }) => {
  const id = await subscribed(request, "practice");
  await signIn(page, /Sign in as Dana/, `${BASE}/billing`);
  await page.getByRole("button", { name: "Change to Studio" }).click();
  const dialog = page.getByRole("dialog", { name: "Change to Studio?" });
  await expect(dialog).toContainText("You keep Practice until");
  await dialog.getByRole("button", { name: "Change to Studio" }).click();
  await expect(page.getByRole("region", { name: "Your plan" })).toContainText(
    /Changes to\s*Studio on/,
  );
  await expect(page.getByText("You\u2019re on Practice.")).toBeVisible();
  expect(await asked(id)).toEqual([
    [
      "PATCH",
      { plan_id: PLAN_IDS.studio, schedule_change_at: "cycle_end", customer_notify: false },
    ],
  ]);
});

test("a refused change says why and offers a new subscription, which replaces the old one", async ({
  page,
  request,
}) => {
  await stubCheckout(page);
  const old = await subscribed(request, "studio", 10, "sub_E2Eupi");
  await signIn(page, /Sign in as Dana/, `${BASE}/billing`);
  await page.getByRole("button", { name: "Upgrade to Practice" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Upgrade to Practice" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "UPI" })).toContainText(
    "Razorpay can't change a subscription paid by UPI. You can start Practice as a new subscription instead.",
  );
  await expect(page.getByText(/Your current Studio subscription is canceled/)).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByRole("button", { name: "Start Practice" }).click();
  await expect(page.getByText("Confirming with Razorpay…")).toBeVisible();
  const next = await page.evaluate(
    () =>
      (window as unknown as { __options: { subscription_id: string } }).__options.subscription_id,
  );
  // Nothing happens to the old one until the new one is active.
  expect((await asked(old)).filter(([m]) => m === "POST")).toEqual([]);
  await razorpaySends(request, "subscription.activated", {
    subscriptionId: next,
    plan: "practice",
  });
  await expect(page.getByText("You\u2019re on Practice.")).toBeVisible(soon);
  await expect
    .poll(async () => (await asked(old)).filter(([m]) => m === "POST"))
    .toEqual([["POST", { cancel_at_cycle_end: false }]]);
});

test("cancel runs to the end of the paid month, then Starter", async ({ page, request }) => {
  const id = await subscribed(request);
  await signIn(page, /Sign in as Dana/, `${BASE}/billing`);
  await page.getByRole("button", { name: "Cancel plan" }).click();
  const dialog = page.getByRole("dialog", { name: "Cancel Studio?" });
  await expect(dialog).toContainText("then you move to Starter");
  await dialog.getByRole("button", { name: "Cancel plan" }).click();
  const plan = page.getByRole("region", { name: "Your plan" });
  await expect(plan).toContainText("Canceled");
  await expect(plan).toContainText("Runs until");
  expect(await asked(id)).toEqual([["POST", { cancel_at_cycle_end: true }]]);
  await expect(page.getByText("You\u2019re on Studio.")).toBeVisible();

  await razorpaySends(request, "subscription.cancelled", { subscriptionId: id, plan: "studio" });
  await page.goto(`${BASE}/staff`);
  await expect(page.getByText(/5 active on Starter, which has room for 1/)).toBeVisible();
  await page.goto(`${BASE}/billing`);
  await expect(page.getByText("You\u2019re on Starter.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Subscribe to Studio" })).toBeVisible();
});

test("past due offers another card, as a new subscription", async ({ page, request }) => {
  await stubCheckout(page);
  const old = await subscribed(request, "studio", 20);
  await razorpaySends(request, "subscription.halted", {
    subscriptionId: old,
    plan: "studio",
    createdAt: daysAgo(3),
  });
  await signIn(page, /Sign in as Dana/, `${BASE}/billing`);
  await expect(page.getByRole("region", { name: "Your plan" })).toContainText("Past due");
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByRole("button", { name: "Pay with another card" }).click();
  await expect(page.getByText("Confirming with Razorpay…")).toBeVisible();
  const next = await page.evaluate(
    () =>
      (window as unknown as { __options: { subscription_id: string } }).__options.subscription_id,
  );
  await razorpaySends(request, "subscription.charged", { subscriptionId: next, plan: "studio" });
  await expect(page.getByRole("alert", { name: "Payment problem" })).toHaveCount(0, soon);
  await expect(page.getByRole("region", { name: "Your plan" })).toContainText("Active");
});
