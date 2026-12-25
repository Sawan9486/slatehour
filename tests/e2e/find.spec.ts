// In a real browser: one answer for every address, the email in the dashboard outbox
// only, the limit, and the way in from a link that no longer works.
import { expect, test, type Page } from "@playwright/test";
import { seriousViolations } from "./axe";
import { HEADING_WIDTHS, loneLastWords } from "./headings";

const ANSWER = "If we have bookings for that email, we've sent the links.";
let ipCounter = 60;
test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `192.0.2.${ipCounter++}` });
});

async function ask(page: Page, email: string) {
  await page.goto("/b/stonecrop/find");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send the links" }).click();
}

test("the same page for an address with bookings and one without", async ({ page }) => {
  // Someone with an appointment: book one.
  await page.goto("/b/stonecrop");
  await page
    .getByRole("link", { name: /Follow-up visit/ })
    .first()
    .click();
  await page.locator('[aria-labelledby^="slots-"] [role="radio"]').first().click();
  await page.getByRole("link", { name: "Continue" }).first().click();
  await page.getByLabel("First name").fill("Faye");
  await page.getByLabel("Last name").fill("Finder");
  await page.getByLabel("Email").fill("faye.finder@example.com");
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "You're booked" })).toBeVisible();

  const shown: string[] = [];
  for (const email of ["Faye.Finder@example.com", "nobody.here@example.com"]) {
    await ask(page, email);
    await expect(page.getByText(ANSWER)).toBeVisible();
    shown.push(await page.locator("main").innerText());
    expect(await page.locator("main").innerHTML()).not.toMatch(/finder|nobody\.here/i);
  }
  expect(shown[1]).toBe(shown[0]);
  expect(await seriousViolations(page)).toEqual([]);

  // Only the business sees the email, and only for the address with bookings.
  await page.goto("/signin?next=/dashboard/stonecrop/outbox");
  await page.getByRole("button", { name: /Sign in as Hannah/ }).click();
  // By path: the sign-in address holds "outbox" too, in ?next=.
  await page.waitForURL((url) => url.pathname === "/dashboard/stonecrop/outbox");
  await page.goto("/dashboard/stonecrop/outbox?kind=manage_links");
  await expect(page.getByText("Faye Finder").first()).toBeVisible();
  await expect(page.getByText(/nobody\.here/)).toHaveCount(0);
});

test("a wrong address is asked for again; the fourth request in an hour waits", async ({
  page,
}) => {
  await ask(page, "faye");
  await expect(page.getByText("Enter an email address, such as lena@example.com.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue("faye");
  for (const width of HEADING_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect(await loneLastWords(page), `${width}px`).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `${width}px scrolls sideways`,
    ).toBe(true);
  }
  expect(await seriousViolations(page)).toEqual([]);
  for (let i = 0; i < 3; i += 1) {
    await ask(page, "often@example.com");
    await expect(page.getByText(ANSWER)).toBeVisible();
  }
  await ask(page, "often@example.com");
  await expect(page.getByText(/That's a few requests in an hour/)).toBeVisible();
});

test("reached from the footer and from a link that doesn't work", async ({ page }) => {
  await page.goto("/b/juniper-row/m/not-a-real-token");
  await page.getByRole("main").getByRole("link", { name: "Find my booking" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Find my booking" })).toBeVisible();
  await page.goto("/b/juniper-row");
  await expect(
    page.getByRole("contentinfo").getByRole("link", { name: "Find my booking" }),
  ).toHaveAttribute("href", "/b/juniper-row/find");
  expect((await page.goto("/b/no-such-business/find"))?.status()).toBe(404);
});
