// In a real browser: the bookings table's filters, search and pages (all in the
// address), a booking's record with its history, and staff kept to their own bookings.
import { expect, test, type Page } from "@playwright/test";
import { seriousViolations } from "./axe";

const BASE = "/dashboard/juniper-row";
// The e2e seed is for 12 May 2026; the real today is later, so every view names its range.
const MAY = "from=2026-05-01&to=2026-05-31";

let ipCounter = 160;
async function signIn(page: Page, who: RegExp, next: string) {
  ipCounter += 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.113.${ipCounter}` });
  await page.goto(`/signin?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: who }).click();
  await page.waitForURL((url) => url.pathname.startsWith(BASE));
}

const table = (page: Page) => page.getByRole("region", { name: "Bookings", exact: true });
const rows = (page: Page) => table(page).locator("tbody tr");

test("filters, search and pages live in the address", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/bookings?${MAY}`);
  const status = page.getByRole("status").filter({ hasText: /bookings/ });
  await expect(status).toContainText(/page 1 of \d+/);
  await expect(rows(page)).toHaveCount(25);
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(status).toContainText("page 2 of");

  // A filter starts again at page 1 and keeps the range.
  await page.getByLabel("Status").selectOption({ label: "Canceled" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/status=canceled/);
  await expect(page).not.toHaveURL(/page=/);
  const badges = rows(page).locator("td:nth-child(6)");
  expect(await badges.count()).toBeGreaterThan(0);
  for (const text of await badges.allTextContents()) expect(text).toBe("Canceled");

  await page.getByRole("link", { name: "Clear" }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE}/bookings$`));
});

test("search finds a client, and the record tells the booking's story", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/bookings?${MAY}&q=keiko+foster`);
  // Two clients share the name, each with a balayage in May; one was canceled and refunded.
  const balayage = rows(page).filter({ hasText: "Balayage" }).filter({ hasText: "Completed" });
  await expect(balayage).toBeVisible();
  for (const text of await rows(page).locator("td:nth-child(3) a").allTextContents()) {
    expect(text).toBe("Keiko Foster");
  }
  await balayage.getByRole("link", { name: "Keiko Foster" }).click();
  await expect(page).toHaveURL(/\/bookings\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Keiko Foster");
  const history = page.getByRole("region", { name: "History" });
  await expect(history.getByText(/^Booked (online|in the dashboard)/)).toBeVisible();
  await expect(history.getByText("The $60 deposit was paid.")).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByRole("link", { name: "All bookings" }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE}/bookings$`));
});

test("staff see their own bookings, and a colleague's record is a 404", async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // As the owner, find one of Teo's bookings.
  await signIn(page, /Sign in as Dana/, `${BASE}/bookings?${MAY}`);
  await page.getByLabel("Staff").selectOption({ label: "Teo" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/staff=/);
  const teos = await rows(page).first().getByRole("link").getAttribute("href");
  expect(teos).toMatch(/\/bookings\/[0-9a-f-]{36}$/);

  const context = await browser.newContext();
  const marisol = await context.newPage();
  await marisol.setViewportSize({ width: 390, height: 844 });
  await signIn(marisol, /Sign in as Marisol/, `${BASE}/bookings?${MAY}`);
  await expect(marisol.getByLabel("Staff")).toHaveCount(0);
  // On a phone the bookings are a list, without "with Teo" lines: every one is hers.
  const list = marisol.getByRole("list", { name: "Bookings" });
  await expect(list.getByRole("listitem").first()).toBeVisible();
  await expect(list.getByText(/ with /)).toHaveCount(0);
  await expect(table(marisol)).toBeHidden();
  expect(await seriousViolations(marisol)).toEqual([]);
  // Teo's record doesn't exist for her.
  expect((await marisol.goto(teos!))!.status()).toBe(404);
  await context.close();
});
