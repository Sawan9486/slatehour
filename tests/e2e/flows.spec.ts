// The flows of PRD section 8 that no other file walks from end to end: from the
// home page to a booking and into the owner's demo, changing an appointment and following its
// emails, a cancellation that comes too late, a no-show, and the reminder for tomorrow. Booking
// with a deposit is in deposits.spec.ts, the plan upgrade in billing.spec.ts.
import { expect, test, type Page } from "@playwright/test";
import { and, eq, ne, sql } from "drizzle-orm";
import { createDatabase, type Database } from "../../src/lib/db/client";
import { bookings } from "../../src/lib/db/schema";
import { stableUuid } from "../../src/lib/seed/random";
import { testDatabaseUrls } from "../test-database";
import { E2E_CRON_SECRET } from "./fake-razorpay";

const STONECROP = stableUuid("stonecrop/tenant");
let db: Database;
test.beforeAll(() => {
  db = createDatabase(testDatabaseUrls().adminUrl, { max: 1 });
});
test.afterAll(() => db.end());

let ipCounter = 170;
test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `198.51.100.${ipCounter++}` });
});

/** From a booking page to "You're booked", in the way a client does it. Returns the booking ID. */
async function book(page: Page, service: RegExp, first: string): Promise<string> {
  await page.getByRole("link", { name: service }).first().click();
  // A few days out, outside the notice period.
  const strip = page.getByRole("radiogroup", { name: /Choose a day/ });
  await strip.locator('[role="radio"]:not([aria-disabled="true"])').nth(4).click();
  await page.locator('[aria-labelledby^="slots-"] [role="radio"]').first().click();
  await page.getByRole("link", { name: "Continue" }).first().click();
  await page.getByLabel("First name").fill(first);
  await page.getByLabel("Last name").fill("Walker");
  await page.getByLabel("Email").fill(`${first.toLowerCase()}.walker@example.com`);
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "You're booked" })).toBeVisible();
  return new URL(page.url()).pathname.split("/").pop()!;
}

/**
 * Moves a booking in time, as if the days had passed. If that person already has someone then, it
 * goes a little earlier: which times are taken depends on the hour the tests run.
 */
async function shift(id: string, wanted: Date) {
  await db.withTenant(STONECROP, async (tx) => {
    const [b] = await tx.select().from(bookings).where(eq(bookings.id, id));
    const others = await tx
      .select({ from: bookings.blockStartAt, to: bookings.blockEndAt })
      .from(bookings)
      .where(and(eq(bookings.staffId, b!.staffId), ne(bookings.id, id)));
    let start = wanted;
    const before = b!.startAt.getTime() - b!.blockStartAt.getTime();
    const length = b!.blockEndAt.getTime() - b!.blockStartAt.getTime();
    const taken = () => {
      const from = start.getTime() - before;
      return others.some((o) => o.from.getTime() < from + length && o.to.getTime() > from);
    };
    while (taken()) start = new Date(start.getTime() - 15 * 60_000);
    const by = start.getTime() - b!.startAt.getTime();
    const move = (d: Date) => new Date(d.getTime() + by);
    await tx
      .update(bookings)
      .set({
        startAt: move(b!.startAt),
        endAt: move(b!.endAt),
        blockStartAt: move(b!.blockStartAt),
        blockEndAt: move(b!.blockEndAt),
        createdAt: new Date(start.getTime() - 5 * 86_400_000),
      })
      .where(eq(bookings.id, id));
  });
}

test("Juniper Row's Color heading hangs into the margin only where there is room", async ({
  page,
}) => {
  await page.goto("/b/juniper-row");
  const left = async (name: string) =>
    (await page.getByRole("heading", { level: 3, name, exact: true }).boundingBox())!.x;
  for (const width of [320, 390, 768, 1024, 1279, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const [cut, color, skin] = [
      await left("Cut and style"),
      await left("Color"),
      await left("Skin and brows"),
    ];
    expect(skin).toBe(cut);
    expect(cut - color).toBe(width >= 1280 ? 80 : 0);
    expect(color).toBeGreaterThanOrEqual(16);
  }
});

test("from the home page: book as a client, then open the owner's demo in one click", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "An appointment book for small businesses",
    }),
  ).toBeVisible();
  // The same two lines at every width.
  for (const width of [320, 390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const lines = await page.getByRole("heading", { level: 1 }).evaluate((h) => {
      const range = document.createRange();
      return [...h.querySelectorAll("span")].map((span) => {
        range.selectNodeContents(span);
        const rects = [...range.getClientRects()];
        return { text: span.textContent, lines: rects.length, right: rects[0]!.right };
      });
    });
    expect(lines.map((l) => [l.text, l.lines])).toEqual([
      ["An appointment book", 1],
      ["for small businesses", 1],
    ]);
    for (const l of lines) expect(l.right).toBeLessThanOrEqual(width - 16);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  // The product itself, not drawings: every picture has loaded.
  for (const img of await page.getByRole("img").all()) {
    if (!(await img.isVisible())) continue;
    await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(100);
  }
  await expect(page.locator("#prices")).toContainText("$29");
  await page.getByRole("link", { name: "Book as a client" }).click();
  await page.waitForURL((url) => url.pathname === "/b/juniper-row");
  await book(page, /Men's cut/, "Hollis");

  await page.goto("/");
  await page.getByRole("link", { name: "Open the owner’s demo" }).click();
  await page.waitForURL((url) => url.pathname === "/dashboard/juniper-row");
  await expect(page.getByText("Dana, owner").first()).toBeVisible();
});

test("without its script, the owner's way in is still a link to sign in", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("link", { name: "Open the owner’s demo" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Slatehour" })).toBeVisible();
  await context.close();
});

test("the confirmation email and its file, then a new time and the Changed email", async ({
  page,
}) => {
  await page.goto("/b/stonecrop");
  await book(page, /Follow-up visit/, "Maren");
  const manage = await page.getByRole("link", { name: "Manage booking" }).getAttribute("href");
  await page.getByRole("link", { name: "See the confirmation email" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Emails for this booking" }),
  ).toBeVisible();
  const file = async () => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: /Download/ }).click(),
    ]);
    const stream = await download.createReadStream();
    let text = "";
    for await (const part of stream) text += String(part);
    return text;
  };
  expect(await file()).toContain("SEQUENCE:0");

  await page.goto(manage!);
  await page.getByRole("link", { name: "Reschedule" }).click();
  await page.locator('[aria-labelledby^="slots-"] [role="radio"]').first().click();
  await page.getByRole("link", { name: "Continue" }).first().click();
  await page.getByRole("button", { name: "Move my appointment" }).click();
  await expect(page.getByRole("status")).toContainText("Your appointment has moved");

  await page.goto(`${manage}/emails`);
  await expect(page.getByText(/^Changed: your appointment at Stonecrop/).first()).toBeVisible();
  const changed = await file();
  expect(changed).toContain("SEQUENCE:1");
  expect(changed).toContain("METHOD:REQUEST");
});

test("too late to cancel online: no button, the phone number, and the server agrees", async ({
  page,
}) => {
  await page.goto("/b/stonecrop");
  const id = await book(page, /Follow-up visit/, "Tobin");
  const manage = (await page.getByRole("link", { name: "Manage booking" }).getAttribute("href"))!;
  await page.goto(`${manage}/cancel`);
  const confirm = page.getByRole("button", { name: /cancel/i });
  await expect(confirm).toBeVisible();

  // The cancel page is open while the notice period begins: 47 hours to go of 48.
  await shift(id, new Date(Date.now() + 47 * 3_600_000));
  await confirm.click();
  await expect(page.getByRole("alert").filter({ hasText: /too late|call/i })).toBeVisible();
  const [b] = await db.withTenant(STONECROP, (tx) =>
    tx.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, id)),
  );
  expect(b!.status).toBe("confirmed");

  await page.goto(manage);
  await expect(page.getByRole("link", { name: "Cancel appointment" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Reschedule" })).toHaveCount(0);
  await expect(
    page
      .getByRole("main")
      .getByText(/\(503\) 555-0182/)
      .first(),
  ).toBeVisible();
});

test("the owner marks someone who didn't come as a no-show", async ({ page }) => {
  await page.goto("/b/stonecrop");
  const id = await book(page, /Follow-up visit/, "Rowena");
  await shift(id, new Date(Date.now() - 2 * 3_600_000));
  await page.goto("/signin?next=/dashboard/stonecrop");
  await page.getByRole("button", { name: /Sign in as Hannah/ }).click();
  await page.waitForURL((url) => url.pathname === "/dashboard/stonecrop");
  await page.waitForLoadState("networkidle");
  await page.goto(`/dashboard/stonecrop/bookings/${id}`);
  await page.getByRole("button", { name: "No-show" }).click();
  await expect(page.getByRole("main").getByText("No-show", { exact: true }).first()).toBeVisible();
  await expect
    .poll(async () => {
      const [b] = await db.withTenant(STONECROP, (tx) =>
        tx.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, id)),
      );
      return b!.status;
    })
    .toBe("no_show");
});

test("the hourly job writes tomorrow's reminder; without the secret it does nothing", async ({
  page,
  request,
}) => {
  await page.goto("/b/stonecrop");
  const id = await book(page, /Follow-up visit/, "Wendell");
  await shift(id, new Date(Date.now() + 20 * 3_600_000));
  const reminded = async () =>
    db.withTenant(STONECROP, async (tx) => {
      const r = await tx.execute<{ n: number }>(
        sql`select count(*)::int as n from email_log where booking_id = ${id} and kind = 'reminder'`,
      );
      return r.rows[0]!.n;
    });
  expect((await request.post("/api/cron/reminders")).status()).toBe(401);
  expect(await reminded()).toBe(0);
  const headers = { authorization: `Bearer ${E2E_CRON_SECRET}` };
  expect((await request.post("/api/cron/reminders", { headers })).status()).toBe(200);
  expect((await request.post("/api/cron/reminders", { headers })).status()).toBe(200);
  expect(await reminded()).toBe(1);

  await page.goto("/signin?next=/dashboard/stonecrop/outbox");
  await page.getByRole("button", { name: /Sign in as Hannah/ }).click();
  await page.waitForURL((url) => url.pathname === "/dashboard/stonecrop/outbox");
  await page.waitForLoadState("networkidle");
  await page.goto("/dashboard/stonecrop/outbox?kind=reminder&q=walker");
  await expect(page.getByText("Wendell Walker").first()).toBeVisible();
});
