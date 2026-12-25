import { expect, test, type Page } from "@playwright/test";
import { seriousViolations } from "./axe";

// The e2e database is seeded for 12 May 2026 and the server runs on the real clock, so every
// seeded booking is in the past: the next two weeks are wide open.

async function openPicker(page: Page, service: RegExp) {
  await page.goto("/b/juniper-row");
  await page.getByRole("link", { name: service }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Choose a time" })).toBeVisible();
}

test("keyboard: staff, day and time are radiogroups with arrow keys, one tab stop each", async ({
  page,
}) => {
  await openPicker(page, /Women's cut and style/);
  const anyone = page.getByRole("radio", { name: /Anyone available/ });
  await anyone.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: /^Dana/ })).toBeFocused();
  await expect(page.getByRole("radio", { name: /^Dana/ })).toHaveAttribute("aria-checked", "true");

  await expect(page.getByRole("status", { name: "Loading times" })).toHaveCount(0);
  // Tab leaves the staff group and lands on the selected day.
  await page.keyboard.press("Tab");
  const strip = page.getByRole("radiogroup", { name: "Choose a day" });
  const focusedDay = strip.locator(":focus");
  await expect(focusedDay).toHaveAttribute("aria-checked", "true");
  const before = await focusedDay.getAttribute("aria-label");
  await page.keyboard.press("ArrowRight");
  const after = await strip.locator(":focus").getAttribute("aria-label");
  expect(after).not.toBe(before);
  // The heading follows the chosen day.
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(after!.replace(/, today$/, ""));

  // Into the first group of times; arrows choose, Continue becomes a link.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const firstTime = page.locator(
    '[role="radiogroup"][aria-labelledby^="slots-"] [role="radio"]:focus',
  );
  await expect(firstTime).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('[role="radio"][aria-checked="true"]:focus')).toHaveCount(1);
  const name = await page.locator('[role="radio"]:focus').getAttribute("aria-label");
  expect(name).toMatch(
    /^[A-Z][a-z]+day, [A-Z][a-z]+ \d+, \d{1,2}:\d{2} [AP]M Central Time \(Austin\)$/,
  );
  await expect(page.getByRole("link", { name: "Continue" })).toBeVisible();
});

test("mobile: 48px time tickets, sticky bar with the chosen time and Continue", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openPicker(page, /Men's cut/);
  const ticket = page.locator('[aria-labelledby^="slots-"] [role="radio"]').first();
  expect((await ticket.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await ticket.click();
  const continueLink = page.getByRole("link", { name: "Continue" });
  await expect(continueLink).toBeVisible();
  const box = (await continueLink.boundingBox())!;
  expect(box.y + box.height).toBeGreaterThan(800 - 80);
  await continueLink.click();
  await expect(page).toHaveURL(/\/b\/juniper-row\/details\?/);
});

test("axe on the time picker: no serious or critical issues", async ({ page }) => {
  await openPicker(page, /Balayage/);
  expect(await seriousViolations(page)).toEqual([]);
});
