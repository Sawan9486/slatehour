// In a real browser: the clients table with search and pages, a client's record with
// their bookings, the links between a booking and its client, and staff kept to their own clients.
import { expect, test, type Page } from "@playwright/test";
import { and, eq, notExists, sql } from "drizzle-orm";
import pg from "pg";
import { createDatabase } from "../../src/lib/db/client";
import { tenantPublicBySlug } from "../../src/lib/db/lookup";
import { bookings, clients, staff } from "../../src/lib/db/schema";
import { testDatabaseUrls } from "../test-database";
import { seriousViolations } from "./axe";

const BASE = "/dashboard/juniper-row";

let ipCounter = 200;
async function signIn(page: Page, who: RegExp, next: string) {
  ipCounter += 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.113.${ipCounter}` });
  await page.goto(`/signin?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: who }).click();
  await page.waitForURL((url) => url.pathname.startsWith(BASE));
}

// A client who has never booked with Marisol, for the staff check.
let notMarisols = "";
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
      const [c] = await tx
        .select({ id: clients.id })
        .from(clients)
        .where(
          notExists(
            tx
              .select({ one: sql`1` })
              .from(bookings)
              .where(and(eq(bookings.clientId, clients.id), eq(bookings.staffId, marisol!.id))),
          ),
        )
        .limit(1);
      notMarisols = c!.id;
    });
  } finally {
    await db.end();
  }
});

test("search a client, open their record, and move between a booking and its client", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/clients`);
  const table = page.getByRole("region", { name: "Clients", exact: true });
  await expect(table.locator("tbody tr")).toHaveCount(25);
  await expect(page.getByRole("status").filter({ hasText: /clients/ })).toContainText(
    /page 1 of \d+/,
  );
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByLabel("Name, email or phone").fill("keiko foster");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/q=keiko\+foster/);
  // Two clients share the name; every row found is one of them.
  for (const name of await table.locator("tbody tr td:first-child a").allTextContents()) {
    expect(name).toBe("Keiko Foster");
  }
  // The email tells them apart.
  await page.getByLabel("Name, email or phone").fill("keiko.foster352@");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await table.getByRole("link", { name: "Keiko Foster" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Keiko Foster");
  await expect(page.getByText(/^Client since \w+ \d{4}\. \d+ visits?/)).toBeVisible();
  const history = page.getByRole("region", { name: "Bookings, newest first" });
  await expect(history.getByText("Balayage")).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  await history.getByRole("row").filter({ hasText: "Balayage" }).getByRole("link").click();
  await expect(page).toHaveURL(/\/bookings\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "Keiko Foster" }).click();
  await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
});

test("staff see their own clients; another's is a 404", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, /Sign in as Marisol/, `${BASE}/clients`);
  await expect(page.getByText("Clients who have booked with you.", { exact: false })).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Clients" }).getByRole("listitem").first(),
  ).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  expect((await page.goto(`${BASE}/clients/${notMarisols}`))!.status()).toBe(404);
});
