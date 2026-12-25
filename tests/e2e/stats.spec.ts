// In a real browser: the Stats page for a seeded month, the period links, a custom
// period that can't be used, the "How these are counted" note, the chart's table view, axe, and
// the page closed to staff. Exact numbers are checked against Fixture Studio in
// tests/integration/stats.test.ts.
import { expect, test, type Page } from "@playwright/test";
import { seriousViolations } from "./axe";

const BASE = "/dashboard/juniper-row";
// The e2e seed is for 12 May 2026, so May 2026 is full of bookings whatever today is.
const MAY = `${BASE}/stats?period=custom&from=2026-05-01&to=2026-05-31`;

let ipCounter = 160;
async function signIn(page: Page, who: RegExp, next: string) {
  ipCounter += 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.113.${ipCounter}` });
  await page.goto(`/signin?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: who }).click();
  await page.waitForURL((url) => url.pathname.startsWith(BASE));
}

for (const width of [1440, 390]) {
  test(`a seeded month at ${width}px: figures, note, chart and tables`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page, /Sign in as Dana/, MAY);
    await expect(page.getByText("Custom, Fri, May 1 to Sun, May 31.")).toBeVisible();
    for (const label of [
      "Bookings",
      "Service revenue",
      "Deposits collected",
      "No-show rate",
      "Cancellations",
    ]) {
      await expect(page.locator("dt", { hasText: label })).toBeVisible();
    }
    await expect(page.getByText(/than the previous 31 days$/).first()).toBeVisible();
    await expect(page.getByLabel("From")).toHaveValue("2026-05-01");

    await page.getByText("How these are counted").click();
    await expect(
      page.getByText(/No-show rate: no-shows out of completed appointments plus no-shows/),
    ).toBeVisible();

    const chart = page.getByRole("img", { name: /^Bookings per day: \d+ in all/ });
    await expect(chart).toBeVisible();
    await page.getByText("Show as a table").click();
    await expect(
      page.getByRole("table", { name: "Bookings per day" }).locator("tbody tr"),
    ).toHaveCount(31);

    for (const label of ["Revenue by service", "Revenue by staff"]) {
      await expect(
        page.getByRole("region", { name: label, exact: true }).locator("tbody tr").first(),
      ).toBeVisible();
    }
    expect(await seriousViolations(page)).toEqual([]);
  });
}

test("period links change the address and the period; bad custom dates fall back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/stats`);
  const nav = page.getByRole("navigation", { name: "Period" });
  await expect(nav.getByRole("link", { name: "Last 30 days" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await nav.getByRole("link", { name: "This week" }).click();
  await expect(page).toHaveURL(/period=week/);
  await expect(page.getByText(/^This week, /)).toBeVisible();
  await expect(nav.getByRole("link", { name: "This week" })).toHaveAttribute(
    "aria-current",
    "true",
  );

  await page.goto(`${BASE}/stats?period=custom&from=2026-05-31&to=2026-05-01`);
  await expect(
    page.getByRole("status").filter({ hasText: "Those dates didn't work" }),
  ).toBeVisible();
  await expect(page.getByText(/^Last 30 days, /)).toBeVisible();
});

test("staff can't open Stats", async ({ page }) => {
  await signIn(page, /Sign in as Marisol/, `${BASE}/hours`);
  const res = await page.goto(`${BASE}/stats`);
  expect(res?.status()).toBe(404);
});
