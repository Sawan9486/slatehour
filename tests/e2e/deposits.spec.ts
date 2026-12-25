import { createHmac } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { createDatabase } from "../../src/lib/db/client";
import { bookings } from "../../src/lib/db/schema";
import { buildEvent, signedEvent, type TestEventType } from "../../src/lib/payments/test-events";
import { testDatabaseUrls } from "../test-database";
import { seriousViolations } from "./axe";
import { FAKE_KEYS, FAKE_RAZORPAY_PORT } from "./fake-razorpay";

// PRD F9 in the browser, against the fake Razorpay (tests/e2e/fake-razorpay.ts). Checkout itself
// is never driven: a stand-in window.Razorpay answers as Checkout does, signed with the fake key
// secret, and the webhooks are signed test events, as `pnpm webhook:send` sends them.

let ipCounter = 120;
test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `198.51.100.${ipCounter++}` });
});

/** Books Balayage ($60 deposit) at the first open time and lands on the pay page; `n` keeps the
 *  clients apart. Never "the n-th time": how many a day has left depends on the real date. */
async function bookDeposit(page: Page, n: number): Promise<{ bookingId: string; url: string }> {
  await page.goto("/b/juniper-row");
  await page
    .getByRole("link", { name: /Balayage/ })
    .first()
    .click();
  // The third open day: today can have too few times left.
  const strip = page.getByRole("radiogroup", { name: /Choose a day/ });
  await strip.locator('[role="radio"]:not([aria-disabled="true"])').nth(2).click();
  await expect(page.getByRole("status", { name: "Loading times" })).toHaveCount(0);
  await page.locator('[aria-labelledby^="slots-"] [role="radio"]').first().click();
  await page.getByRole("link", { name: "Continue" }).first().click();
  await expect(page.getByText(/Deposit \$60: paid next, by card\./)).toBeVisible();
  await page.getByLabel("First name").fill("Lena");
  await page.getByLabel("Last name").fill("Ortiz");
  await page.getByLabel("Email").fill(`lena.pay${n}@example.com`);
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await expect(page).toHaveURL(/\/b\/juniper-row\/pay\/[0-9a-f-]{36}$/);
  return { bookingId: page.url().split("/").pop()!, url: page.url() };
}

async function orderFor(bookingId: string) {
  const res = await fetch(`http://127.0.0.1:${FAKE_RAZORPAY_PORT}/__orders`);
  const orders = (await res.json()) as {
    id: string;
    amount: number;
    notes: Record<string, string>;
  }[];
  const order = orders.find((o) => o.notes.booking_id === bookingId);
  if (!order) throw new Error("no order for the booking");
  return order;
}

async function sendWebhook(
  request: APIRequestContext,
  type: TestEventType,
  bookingId: string,
  paymentId: string,
) {
  const order = await orderFor(bookingId);
  const event = buildEvent(type, {
    tenantId: order.notes.tenant_id!,
    bookingId,
    orderId: order.id,
    paymentId,
    amountCents: order.amount,
  });
  const signed = signedEvent(FAKE_KEYS.RAZORPAY_WEBHOOK_SECRET, event);
  return request.post("/api/razorpay/webhook", { headers: signed.headers, data: signed.body });
}

/** window.Razorpay that "pays" at once and hands back a signature made with `secret`. */
async function stubCheckout(page: Page, secret = FAKE_KEYS.RAZORPAY_KEY_SECRET) {
  await page.exposeFunction("__sign", (orderId: string, paymentId: string) =>
    createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex"),
  );
  await page.addInitScript(() => {
    type Options = { order_id: string; handler: (r: Record<string, string>) => void };
    const w = window as unknown as {
      Razorpay: unknown;
      __sign: (o: string, p: string) => Promise<string>;
      __options?: unknown;
      __opened?: number;
    };
    w.Razorpay = class {
      private o: Options;
      constructor(o: Options) {
        this.o = o;
        w.__options = o;
      }
      on() {}
      open() {
        w.__opened = (w.__opened ?? 0) + 1;
        const paymentId = `pay_E2E${Date.now()}`;
        void w.__sign(this.o.order_id, paymentId).then((sig) =>
          this.o.handler({
            razorpay_payment_id: paymentId,
            razorpay_order_id: this.o.order_id,
            razorpay_signature: sig,
          }),
        );
      }
    };
  });
}

/** How many times this page opened Checkout. */
const opened = (page: Page) =>
  page.evaluate(() => (window as unknown as { __opened?: number }).__opened ?? 0);

test("a deposit booking is held on the pay page; another browser sees nothing", async ({
  page,
}) => {
  const { url, bookingId } = await bookDeposit(page, 0);
  await expect(
    page.getByRole("heading", { level: 1, name: "Pay the deposit to book" }),
  ).toBeVisible();
  const card = page.getByRole("article");
  await expect(card.getByText("Pending payment")).toBeVisible();
  await expect(card.getByText("$60", { exact: true })).toBeVisible();
  await expect(card.getByText(/We're holding this time until \d{1,2}:\d{2} [AP]M\./)).toBeVisible();
  await expect(card.getByRole("button", { name: "Pay $60 deposit" })).toBeVisible();
  await expect(card.getByText(/4100 2800 0000 1007/)).toBeVisible();
  await expect(card.getByText(/press Success/)).toBeVisible();
  // F9.1: the order was made for the stored deposit, with Slatehour's notes.
  const order = await orderFor(bookingId);
  expect(order).toMatchObject({ amount: 6000, currency: "USD", notes: { app: "slatehour" } });
  expect(await seriousViolations(page)).toEqual([]);

  const other = await page.context().browser()!.newPage();
  await other.goto(url);
  await expect(other.getByRole("heading", { name: "This payment page has closed" })).toBeVisible();
  await expect(other.getByText("Balayage")).toHaveCount(0);
  await other.close();
});

test("a tap on Pay before the scripts are there opens Checkout once", async ({ page }) => {
  await stubCheckout(page);
  await bookDeposit(page, 9);
  let release = () => {};
  const go = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await go;
    await route.continue().catch(() => {});
  });
  let started = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.headers()["next-action"]) started += 1;
  });
  await page.reload({ waitUntil: "commit" });
  const pay = page.getByRole("button", { name: "Pay $60 deposit" });
  await pay.click();
  await expect(pay).toHaveAttribute("data-tapped", "");
  expect(started).toBe(0);
  release();
  await expect(page.getByText("Confirming your payment…")).toBeVisible();
  expect(await opened(page)).toBe(1);
});

test("a normal tap on Pay opens Checkout once; so does one while React waits for its script", async ({
  page,
}) => {
  await stubCheckout(page);
  await bookDeposit(page, 8);
  const pay = page.getByRole("button", { name: "Pay $60 deposit" });
  await page.reload({ waitUntil: "networkidle" });
  await pay.click();
  await expect(page.getByText("Confirming your payment…")).toBeVisible();
  // Long enough for a second, late answer to the same tap to show.
  await page.waitForTimeout(500);
  expect(await opened(page)).toBe(1);

  let release = () => {};
  const go = new Promise<void>((resolve) => (release = resolve));
  let held = 0;
  await page.route("**/_next/static/**/*.js*", async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (body.includes("checkout.razorpay.com")) {
      held += 1;
      await go;
    }
    await route.fulfill({ response, body }).catch(() => {});
  });
  await page.reload({ waitUntil: "commit" });
  await expect
    .poll(() =>
      page.evaluate(() => Object.keys(document).some((k) => k.startsWith("__reactContainer"))),
    )
    .toBe(true);
  expect(held).toBeGreaterThan(0);
  await pay.click();
  await expect(pay).toHaveAttribute("data-tapped", "");
  release();
  await expect(page.getByText("Confirming your payment…")).toBeVisible();
  await page.waitForTimeout(500);
  expect(await opened(page)).toBe(1);
});

test("Checkout success shows Confirming; only the order.paid webhook confirms", async ({
  page,
  request,
}) => {
  await stubCheckout(page);
  const { bookingId } = await bookDeposit(page, 1);
  await page.getByRole("button", { name: "Pay $60 deposit" }).click();
  await expect(page.getByText("Confirming your payment…")).toBeVisible();
  const options = (await page.evaluate(
    () => (window as unknown as { __options: unknown }).__options,
  )) as Record<string, unknown>;
  expect(options).toMatchObject({
    key: FAKE_KEYS.RAZORPAY_KEY_ID,
    amount: 6000,
    currency: "USD",
    prefill: { email: "client@example.com", contact: "+15125550123" },
    readonly: { email: true, contact: true },
    remember_customer: false,
  });
  expect(options.timeout).toBeGreaterThan(1700);
  expect(options.timeout).toBeLessThanOrEqual(1800);
  // Still pending: the signature alone confirms nothing.
  await page.waitForTimeout(2500);
  await expect(page).toHaveURL(/\/pay\//);

  const res = await sendWebhook(request, "order.paid", bookingId, `pay_E2Epaid${Date.now()}`);
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, result: "confirmed" });
  await expect(page).toHaveURL(new RegExp(`/confirmed/${bookingId}$`), { timeout: 10_000 });
  await expect(page.getByRole("heading", { level: 1, name: "You're booked" })).toBeVisible();
  await expect(page.getByText("Your $60 deposit is paid.")).toBeVisible();

  // A replay changes nothing.
  const again = await sendWebhook(request, "order.paid", bookingId, `pay_E2Eother${Date.now()}`);
  expect(await again.json()).toMatchObject({ ok: true, result: "second payment ignored" });
});

test("a wrong Checkout signature is refused and the page keeps waiting", async ({ page }) => {
  await stubCheckout(page, "not-the-key-secret");
  await bookDeposit(page, 2);
  await page.getByRole("button", { name: "Pay $60 deposit" }).click();
  await expect(page.getByText(/We couldn't check that payment\./)).toBeVisible();
  await expect(page).toHaveURL(/\/pay\//);
});

test("the webhook refuses unsigned events and ignores other apps' events", async ({ request }) => {
  const unsigned = await request.post("/api/razorpay/webhook", {
    headers: { "content-type": "application/json", "x-razorpay-event-id": "evt_e2eunsigned" },
    data: JSON.stringify({ event: "order.paid" }),
  });
  expect(unsigned.status()).toBe(400);
  const event = buildEvent("order.paid", {
    tenantId: "00000000-0000-4000-8000-000000000000",
    bookingId: "00000000-0000-4000-8000-000000000001",
    orderId: "order_ANOTHER1",
    paymentId: "pay_ANOTHER1",
    amountCents: 100,
    notes: [],
  });
  const signed = signedEvent(FAKE_KEYS.RAZORPAY_WEBHOOK_SECRET, event);
  const other = await request.post("/api/razorpay/webhook", {
    headers: signed.headers,
    data: signed.body,
  });
  expect(other.status()).toBe(200);
  expect(await other.json()).toMatchObject({ result: "ignored: not slatehour" });
});

test("a hold that ran out says so; a payment after it confirms while the time is free", async ({
  page,
  request,
}) => {
  const { bookingId, url } = await bookDeposit(page, 3);
  const db = createDatabase(testDatabaseUrls().adminUrl, { max: 1 });
  try {
    const tenantId = (await orderFor(bookingId)).notes.tenant_id!;
    await db.withTenant(tenantId, (tx) =>
      tx
        .update(bookings)
        .set({ holdExpiresAt: new Date(Date.now() - 60_000) })
        .where(eq(bookings.id, bookingId)),
    );
  } finally {
    await db.end();
  }
  await page.goto(url);
  await expect(
    page.getByRole("heading", { level: 1, name: "Your hold on this time ran out" }),
  ).toBeVisible();
  await expect(page.getByText(/Nothing was charged\./)).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  const res = await sendWebhook(request, "order.paid", bookingId, `pay_E2Elate${Date.now()}`);
  expect(await res.json()).toMatchObject({ result: "confirmed" });
  await page.goto(url);
  await expect(page).toHaveURL(new RegExp(`/confirmed/${bookingId}$`));
});
