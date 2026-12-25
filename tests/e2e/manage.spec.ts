import { expect, test, type Page } from "@playwright/test";
import { seriousViolations } from "./axe";

// The manage link end to end: book, open the link from the confirmation, reschedule, cancel.
// Seeded for 12 May 2026; the server runs on the real clock, so these bookings are new ones.

let ipCounter = 60;

async function bookAndManage(page: Page, slug: string, service: RegExp, n: number) {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `198.51.100.${ipCounter++}` });
  await page.goto(`/b/${slug}`);
  await page.getByRole("link", { name: service }).first().click();
  // A day a few days out, so the appointment is outside the cancellation window.
  const strip = page.getByRole("radiogroup", { name: /Choose a day/ });
  await strip.locator('[role="radio"]:not([aria-disabled="true"])').nth(4).click();
  await expect(page.getByRole("status", { name: "Loading times" })).toHaveCount(0);
  await page.locator('[aria-labelledby^="slots-"] [role="radio"]').nth(n).click();
  await page.getByRole("link", { name: "Continue" }).first().click();
  await page.getByLabel("First name").fill("Lena");
  await page.getByLabel("Last name").fill("Ortiz");
  await page.getByLabel("Email").fill(`lena.ortiz${ipCounter}@example.com`);
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "You're booked" })).toBeVisible();
  await page.getByRole("link", { name: "Manage booking" }).click();
  await expect(page).toHaveURL(new RegExp(`/b/${slug}/m/[A-Za-z0-9_-]{43}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Your appointment" })).toBeVisible();
  return page.url();
}

test("reschedule: picker, confirm, moved notice, calendar file with SEQUENCE 1", async ({
  page,
}) => {
  const manage = await bookAndManage(page, "juniper-row", /Men's cut/, 0);
  expect(await seriousViolations(page)).toEqual([]);
  const before = await page.getByRole("article").innerText();

  await page.getByRole("link", { name: "Reschedule" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Choose a new time" })).toBeVisible();
  await expect(page.getByRole("status", { name: "Loading times" })).toHaveCount(0);
  expect(await seriousViolations(page)).toEqual([]);
  // Another day: late in the day, today has few times left.
  const strip = page.getByRole("radiogroup", { name: /Choose a day/ });
  await strip.locator('[role="radio"]:not([aria-disabled="true"])').nth(5).click();
  await page.locator('[aria-labelledby^="slots-"] [role="radio"]').nth(3).click();
  await page.getByRole("link", { name: "Continue" }).first().click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Move your appointment?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Move my appointment" }).click();

  await expect(page).toHaveURL(`${manage}?done=moved`);
  await expect(page.getByRole("status")).toContainText("Your appointment has moved");
  expect(await page.getByRole("article").innerText()).not.toEqual(before);

  const ics = await (await page.request.get(`${manage}/appointment.ics`)).text();
  expect(ics).toContain("METHOD:REQUEST");
  expect(ics).toContain("SEQUENCE:1");
});

test("cancel asks first, then cancels; the page then has nothing to change", async ({ page }) => {
  const manage = await bookAndManage(page, "stonecrop", /Short follow-up/, 1);
  await page.getByRole("link", { name: "Cancel appointment" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Cancel this appointment?" }),
  ).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByRole("link", { name: "Keep my appointment" }).click();
  await expect(page).toHaveURL(manage);

  await page.getByRole("link", { name: "Cancel appointment" }).click();
  await page.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(page).toHaveURL(`${manage}?done=canceled`);
  await expect(page.getByText("Nothing left to change.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Reschedule" })).toHaveCount(0);
  const ics = await (await page.request.get(`${manage}/appointment.ics`)).text();
  expect(ics).toContain("METHOD:CANCEL");

  // The cancel page no longer offers to cancel.
  await page.goto(`${manage}/cancel`);
  await expect(page).toHaveURL(manage);
});

test("a wrong token and another business's path show the same invalid-link page", async ({
  page,
}) => {
  const manage = await bookAndManage(page, "juniper-row", /Men's cut/, 2);
  const token = manage.split("/m/")[1]!;
  for (const url of [
    `/b/juniper-row/m/${"A".repeat(43)}`,
    `/b/juniper-row/m/short`,
    `/b/stonecrop/m/${token}`,
  ]) {
    await page.goto(url);
    await expect(
      page.getByRole("heading", { level: 1, name: "This link doesn't work" }),
    ).toBeVisible();
    await expect(page.getByText("Lena")).toHaveCount(0);
  }
  expect(await seriousViolations(page)).toEqual([]);
  expect((await page.request.get(`/b/stonecrop/m/${token}/appointment.ics`)).status()).toBe(404);
});
