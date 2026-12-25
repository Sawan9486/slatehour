// In a real browser against the production build: the day calendar with 60
// bookings renders in under a second, the side panel and its actions, a booking made by clicking
// an empty slot, the list view, and staff limited to their own column.
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { and, asc, eq } from "drizzle-orm";
import { DateTime } from "luxon";
import pg from "pg";
import { planBooking } from "../../src/lib/booking/create";
import { unusableTokenHash } from "../../src/lib/booking/tokens";
import { createDatabase } from "../../src/lib/db/client";
import { tenantPublicBySlug } from "../../src/lib/db/lookup";
import { bookings, clients, services, staff } from "../../src/lib/db/schema";
import { testDatabaseUrls } from "../test-database";
import { seriousViolations } from "./axe";

// A Tuesday three to four weeks from the real today: after the seed's bookings and inside the
// tenant's 60-day horizon, which dashboard bookings respect like public ones.
const ZONE = "America/Chicago";
const busy = DateTime.now().setZone(ZONE).startOf("day").plus({ weeks: 3 }).set({ weekday: 2 });
const BUSY_DAY = busy.toISODate()!;
const QUIET_DAY = busy.plus({ days: 1 }).toISODate()!;
const WEEK_OF = new RegExp(`^Week of ${busy.set({ weekday: 1 }).toFormat("LLLL d")}\\b`);
const BASE = "/dashboard/juniper-row";

let ipCounter = 120;
async function signIn(page: Page, who: RegExp, next: string) {
  ipCounter += 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.113.${ipCounter}` });
  await page.goto(`/signin?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: who }).click();
  await page.waitForURL((url) => url.pathname.startsWith(BASE));
}

const calendar = (page: Page) => page.getByRole("region", { name: /by staff member/ });
const blocks = (page: Page) => calendar(page).locator("button[aria-pressed]");

test.beforeAll(async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const tenantId = (await tenantPublicBySlug(pool, "juniper-row"))!.id;
  await pool.end();
  const db = createDatabase(testDatabaseUrls().adminUrl, { max: 1 });
  try {
    await db.withTenant(tenantId, async (tx) => {
      const people = await tx
        .select({ id: staff.id })
        .from(staff)
        .where(eq(staff.active, true))
        .orderBy(asc(staff.sortOrder));
      const [service] = await tx
        .select()
        .from(services)
        .where(and(eq(services.name, "Men's cut"), eq(services.tenantId, tenantId)));
      const [client] = await tx.select({ id: clients.id }).from(clients).limit(1);
      // 60 bookings: 12 for each of five people, 35 minutes apart from 10:00.
      const rows = people.slice(0, 5).flatMap((p) =>
        Array.from({ length: 12 }, (_, i) => {
          const plan = planBooking({
            tenantId,
            service: { ...service!, depositCents: 0 },
            staffId: p.id,
            staffServiceIds: new Set([service!.id]),
            clientId: client!.id,
            start: busy
              .set({ hour: 10 })
              .plus({ minutes: i * 35 })
              .toJSDate(),
            status: { kind: "fixed", status: "confirmed", depositStatus: "none" },
            now: new Date(),
            source: "dashboard",
            manageTokenHash: unusableTokenHash(),
          });
          if (!plan.ok) throw new Error(plan.code);
          return { ...plan.row, id: randomUUID() };
        }),
      );
      expect(rows).toHaveLength(60);
      // This runs again after a failed test: the bookings are already there then.
      await tx.insert(bookings).values(rows).onConflictDoNothing();
    });
  } finally {
    await db.end();
  }
});

test("a day with 60 bookings renders in under a second", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/calendar?day=${BUSY_DAY}`);
  await expect(blocks(page)).toHaveCount(60);
  // Measured on a second load, so the first request's connection set-up isn't counted.
  const started = Date.now();
  await page.goto(`${BASE}/calendar?day=${BUSY_DAY}`);
  await expect(blocks(page)).toHaveCount(60);
  await expect(blocks(page).last()).toBeVisible();
  const elapsed = Date.now() - started;
  test.info().annotations.push({ type: "render-ms", description: String(elapsed) });
  expect(elapsed).toBeLessThan(1000);
  expect(await seriousViolations(page)).toEqual([]);
});

test("a booking opens in the side panel, by URL too, and the list view holds the same bookings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/calendar?day=${BUSY_DAY}`);
  const first = blocks(page).first();
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  const panel = page.getByRole("complementary", { name: /, 10:00/ });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("link", { name: "Open full record" })).toBeVisible();
  await expect(page).toHaveURL(/booking=[0-9a-f-]{36}/);
  // A future appointment can be canceled, not completed.
  await expect(panel.getByRole("button", { name: "Mark completed" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Cancel booking" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("complementary", { name: /, 10:00/ })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  await page
    .getByRole("navigation", { name: "Show as" })
    .getByRole("link", { name: "List" })
    .click();
  const table = page.getByRole("region", { name: "Bookings in this view" });
  await expect(table.locator("tbody tr")).toHaveCount(60);
});

test("clicking an empty slot books it through the same checks, and cancel frees it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/calendar?day=${QUIET_DAY}`);
  const grid = calendar(page);
  await expect(grid).toBeVisible();
  // Dana's column (the first), at 11:00: 16px for each quarter-hour after the grid's first hour.
  const startMin = Number(await grid.locator("[data-start-min]").getAttribute("data-start-min"));
  const column = grid.locator("[data-start-min] > div.relative.border-l").first();
  const box = (await column.boundingBox())!;
  await column.click({ position: { x: box.width / 2, y: ((11 * 60 - startMin) / 15) * 16 + 8 } });

  const form = page.getByRole("complementary", { name: "New booking" });
  await expect(form).toBeVisible();
  await expect(form.getByLabel("Time")).toHaveValue("11:00");
  await form.getByLabel("Service").selectOption({ label: "Men's cut (30 min, $45)" });
  await form.getByLabel("First name").fill("Rowan");
  await form.getByLabel("Last name").fill("Pike");
  await form.getByLabel("Email").fill(`rowan.${Date.now()}@example.com`);
  await form.getByRole("button", { name: "Book it" }).click();

  // The toast, and its copy for screen readers.
  await expect(
    page.getByText(/Booked\. Rowan's confirmation is in the outbox\./).first(),
  ).toBeVisible();
  const made = page.getByRole("button", {
    name: /11:00 AM to 11:30 AM, Rowan Pike, Men's cut, with Dana/,
  });
  await expect(made).toBeVisible();

  // The same time again is refused with nearby times to choose from.
  await page.getByRole("button", { name: "New booking" }).click();
  const again = page.getByRole("complementary", { name: "New booking" });
  await again.getByLabel("Time").selectOption("11:00");
  await again.getByLabel("Service").selectOption({ label: "Men's cut (30 min, $45)" });
  await again.getByLabel("First name").fill("Sam");
  await again.getByLabel("Last name").fill("Ito");
  await again.getByLabel("Email").fill(`sam.${Date.now()}@example.com`);
  await again.getByRole("button", { name: "Book it" }).click();
  await expect(again.getByRole("alert")).toContainText("That time isn't open");
  await expect(again.getByText("Open nearby:")).toBeVisible();

  await made.click();
  await page
    .getByRole("complementary", { name: /Rowan Pike/ })
    .getByRole("button", { name: "Cancel booking" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Cancel this booking?" });
  await dialog.getByRole("button", { name: "Cancel booking" }).click();
  await expect(page.getByText("Canceled. The client's email is in the outbox.")).toBeVisible();
  await expect(made).toHaveCount(0);
});

test("staff see their own column only, and can't open owner pages", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, /Sign in as Marisol/, `${BASE}/calendar?day=${BUSY_DAY}`);
  await expect(blocks(page)).toHaveCount(12);
  await expect(calendar(page).getByText("Marisol", { exact: true })).toBeVisible();
  await expect(calendar(page).getByText("Dana", { exact: true })).toHaveCount(0);
  expect((await page.goto(`${BASE}/stats`))!.status()).toBe(404);
});

test("week view: seven days, today's ribbon, and one person at a time", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/calendar?view=week&day=${BUSY_DAY}`);
  const week = () => page.getByRole("region", { name: WEEK_OF });
  // An owner with a column of their own starts on it.
  await expect(page.getByRole("combobox", { name: "Show" })).toHaveValue(/[0-9a-f-]{36}/);
  await expect(week().locator("button[aria-pressed]")).toHaveCount(12);
  await page.getByRole("combobox", { name: "Show" }).selectOption({ label: "All staff" });
  await expect(page).toHaveURL(/staff=all/);
  await expect(week().locator("button[aria-pressed]")).toHaveCount(60);
  await page.getByRole("combobox", { name: "Show" }).selectOption({ label: "Marisol" });
  await expect(page).toHaveURL(/staff=[0-9a-f-]{36}/);
  await expect(week().locator("button[aria-pressed]")).toHaveCount(12);
  // The person stays while moving through weeks.
  await page.getByRole("link", { name: "Next week" }).click();
  await expect(page).toHaveURL(/staff=[0-9a-f-]{36}/);
  expect(await seriousViolations(page)).toEqual([]);
});

test("on a phone the panel slides over the calendar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, /Sign in as Dana/, `${BASE}/calendar?day=${BUSY_DAY}`);
  await blocks(page).first().click();
  const sheet = page.getByRole("dialog", { name: /, 10:00/ });
  await expect(sheet).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await sheet.getByRole("button", { name: "Close panel" }).click();
  await expect(sheet).toHaveCount(0);
});
