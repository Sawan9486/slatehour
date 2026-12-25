// In a real browser: the owner adds a service (with a field error first), meets the
// plan limit on a sixth active staff member, and adds time off over a booking (listed, then saved
// anyway, then removed). Staff read their hours, change their own breaks, and can't reach owner
// pages. Nothing here changes what other specs rely on: the service is added switched off, breaks
// are put back, and the time off is removed.
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { DateTime } from "luxon";
import pg from "pg";
import { planBooking } from "../../src/lib/booking/create";
import { unusableTokenHash } from "../../src/lib/booking/tokens";
import { createDatabase } from "../../src/lib/db/client";
import { tenantPublicBySlug } from "../../src/lib/db/lookup";
import { bookings, clients, services, staff } from "../../src/lib/db/schema";
import { testDatabaseUrls } from "../test-database";
import { seriousViolations } from "./axe";

const BASE = "/dashboard/juniper-row";
const ZONE = "America/Chicago";
// A Wednesday five weeks out: clear of the calendar spec's busy week.
const OFF_DAY = DateTime.now().setZone(ZONE).startOf("day").plus({ weeks: 5 }).set({ weekday: 3 });

let ipCounter = 120;
async function signIn(page: Page, who: RegExp, next: string) {
  ipCounter += 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.113.${ipCounter}` });
  await page.goto(`/signin?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: who }).click();
  await page.waitForURL((url) => url.pathname.startsWith(BASE));
}

let marisolId = "";
test.beforeAll(async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const tenantId = (await tenantPublicBySlug(pool, "juniper-row"))!.id;
  await pool.end();
  const db = createDatabase(testDatabaseUrls().adminUrl, { max: 1 });
  try {
    await db.withTenant(tenantId, async (tx) => {
      const [marisol] = await tx
        .select({ id: staff.id })
        .from(staff)
        .where(eq(staff.displayName, "Marisol"));
      marisolId = marisol!.id;
      const [service] = await tx
        .select()
        .from(services)
        .where(and(eq(services.name, "Blowout"), eq(services.tenantId, tenantId)));
      const [client] = await tx.select({ id: clients.id }).from(clients).limit(1);
      const plan = planBooking({
        tenantId,
        service: { ...service!, depositCents: 0 },
        staffId: marisolId,
        staffServiceIds: new Set([service!.id]),
        clientId: client!.id,
        start: OFF_DAY.set({ hour: 11 }).toJSDate(),
        status: { kind: "fixed", status: "confirmed", depositStatus: "none" },
        now: new Date(),
        source: "dashboard",
        manageTokenHash: unusableTokenHash(),
      });
      if (!plan.ok) throw new Error(plan.code);
      // beforeAll runs again in a fresh worker after a failure: the booking may be there already.
      const [already] = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(eq(bookings.staffId, marisolId), eq(bookings.startAt, plan.row.startAt)));
      if (!already) await tx.insert(bookings).values({ ...plan.row, id: randomUUID() });
    });
  } finally {
    await db.end();
  }
});

test("the owner adds a service, after fixing a field", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/services`);
  await expect(page.getByRole("heading", { level: 1, name: "Services" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Services", exact: true })).toContainText(
    "Balayage",
  );
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByRole("link", { name: "Add service" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New service" })).toBeVisible();
  await page.getByLabel("Group").fill("Treatments");
  await page.getByLabel("Price").fill("40");
  // The row's label covers the box, so the label takes the click.
  await page.locator("label[for=sv-active]").click();
  await expect(page.getByLabel("Bookable")).not.toBeChecked();
  await page.getByRole("button", { name: "Add service" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Check the highlighted fields." }),
  ).toBeVisible();
  // What was typed stays after a refused save.
  await expect(page.getByLabel("Price")).toHaveValue("40");
  await expect(page.getByLabel("Name")).toHaveAttribute("aria-invalid", "true");
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByLabel("Name").fill("Scalp treatment");
  await page.getByRole("button", { name: "Add service" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Scalp treatment" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save service" })).toBeVisible();

  await page.getByRole("link", { name: "All services" }).click();
  const row = page.getByRole("row", { name: /Scalp treatment/ });
  await expect(row).toContainText("$40");
  await expect(row).toContainText("Off");
});

test("a sixth active staff member on Studio meets the plan prompt", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/staff`);
  await expect(page.getByText("5 of 5 active places used on Studio.")).toBeVisible();
  await page.getByRole("link", { name: "Add staff member" }).click();
  await expect(
    page.getByRole("heading", {
      name: "Studio has room for 5 active staff, and all 5 are in use.",
    }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "See plans" })).toHaveAttribute(
    "href",
    `${BASE}/billing`,
  );
  expect(await seriousViolations(page)).toEqual([]);
});

test("time off over a booking lists it, saves only when confirmed, and keeps the booking", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/hours?staff=${marisolId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Hours for Marisol" })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  const day = OFF_DAY.toISODate()!;
  await page.getByLabel("First day").fill(day);
  await page.getByLabel("Last day").fill(day);
  await page.getByLabel("Reason (optional)").fill("Training day");
  await page.getByRole("button", { name: "Add time off" }).click();
  const warning = page.getByRole("alert").filter({ hasText: "overlaps a booking" });
  await expect(warning).toContainText("Nothing is canceled");
  await expect(warning.getByRole("link")).toContainText("11:00 AM");
  await expect(page.getByRole("list", { name: "Time off coming up" })).toHaveCount(0);

  await page.getByRole("button", { name: "Save anyway" }).click();
  await expect(
    page.getByText("The booking it overlaps is still on the calendar.").first(),
  ).toBeVisible();
  const coming = page.getByRole("list", { name: "Time off coming up" });
  await expect(coming).toContainText("Training day");

  await coming.getByRole("button", { name: /Remove time off/ }).click();
  await expect(page.getByText("Time off removed.").first()).toBeVisible();
  await expect(page.getByText("No time off coming up.")).toBeVisible();
});

test("staff read their hours, change their own breaks, and can't open owner pages", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // Asking for someone else's hours still shows Marisol her own.
  await signIn(page, /Sign in as Marisol/, `${BASE}/hours?staff=${randomUUID()}`);
  await expect(page.getByRole("heading", { level: 1, name: "Your hours" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save hours" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Working hours" })).toContainText(
    "10:00 AM to 7:00 PM",
  );
  expect(await seriousViolations(page)).toEqual([]);

  const breaks = page.getByRole("region", { name: "Breaks" });
  await breaks.getByRole("button", { name: "Add a break" }).first().click();
  await page.getByLabel("Monday break 1, start").fill("16:00");
  await page.getByLabel("Monday break 1, end").fill("16:15");
  await page.getByLabel("Monday break 1, label").fill("Call");
  await breaks.getByRole("button", { name: "Save breaks" }).click();
  await expect(page.getByText("Breaks saved.").first()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Monday break 1, label")).toHaveValue("Call");

  // Put it back.
  await page.getByRole("button", { name: "Remove Monday break 1" }).click();
  await breaks.getByRole("button", { name: "Save breaks" }).click();
  await expect(page.getByText("Breaks saved.").last()).toBeVisible();

  const notFound = await page.goto(`${BASE}/services/new`);
  expect(notFound?.status()).toBe(404);
  await page.goto(`${BASE}/services`);
  await expect(page.getByRole("link", { name: "Add service" })).toHaveCount(0);
});
