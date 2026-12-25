// The page is on screen before its scripts run. A tap in that moment must count: the times, days
// and people of the picker, the sign-in rows, the pay button and the find form. The scripts are
// held back here until the tap is made, as on a slow phone, so every tap is an early one.
import { expect, test, type Page } from "@playwright/test";

let ipCounter = 1;
test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `198.18.7.${ipCounter++}` });
  await page.setViewportSize({ width: 390, height: 844 });
});

/** Holds every script file of the app until the returned function is called. */
async function holdScripts(page: Page): Promise<() => void> {
  let release = () => {};
  const go = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await go;
    // A page that was left meanwhile takes its requests with it.
    await route.continue().catch(() => {});
  });
  return release;
}

const early = { waitUntil: "commit" } as const;
const times = (page: Page) => page.locator('[aria-labelledby^="slots-"] [role="radio"]');
const openDays = (page: Page) =>
  page
    .getByRole("radiogroup", { name: "Choose a day" })
    .locator('[role="radio"]:not([aria-disabled="true"])');
/** "Tuesday, December 29, 10:00 AM Central Time (Austin)", without the person. */
const nameOf = async (radio: ReturnType<typeof times>) =>
  (await radio.getAttribute("aria-label"))!.replace(/, with .*$/, "");

async function openPicker(page: Page) {
  await page.goto("/b/juniper-row", early);
  await page.getByRole("link", { name: /Men's cut/ }).click({ noWaitAfter: true });
  await expect(times(page).first()).toBeVisible();
}

test("a time tapped before the scripts are there is chosen", async ({ page }) => {
  const release = await holdScripts(page);
  await openPicker(page);
  const tapped = times(page).last();
  const name = await nameOf(tapped);
  await tapped.click();
  // It shows at once that the tap counts; nothing can have answered it yet.
  await expect(tapped).toHaveAttribute("data-tapped", "");
  await expect(tapped).toHaveAttribute("aria-checked", "false");
  release();
  await expect(tapped).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("[data-tapped]")).toHaveCount(0);
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/b\/juniper-row\/details\?/);
  const [day, clock] = [name.split(", ").slice(0, 2).join(", "), name.match(/\d+:\d\d [AP]M/)![0]];
  await expect(page.getByRole("main")).toContainText(day);
  await expect(page.getByRole("main")).toContainText(clock);
});

// Not held but late, by different amounts: some taps land while the page is starting up.
for (const ms of [0, 100, 300, 900]) {
  test(`a time tapped at once is chosen when each script takes ${ms} ms more`, async ({ page }) => {
    await page.route("**/_next/static/**/*.js*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      await route.continue().catch(() => {});
    });
    await openPicker(page);
    const tapped = times(page).last();
    await tapped.click();
    await expect(tapped).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("link", { name: "Continue" })).toBeVisible();
  });
}

test("a day tapped early opens; an early person and time are both kept", async ({ page }) => {
  let release = await holdScripts(page);
  await openPicker(page);
  const day = openDays(page).nth(2);
  const label = (await day.getAttribute("aria-label"))!;
  await day.click();
  release();
  await expect(day).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(label);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  release = await holdScripts(page);
  await page.reload(early);
  // The person the first time is with: that time is theirs, so it stays once they are chosen.
  const first = times(page).first();
  const person = (await first.getAttribute("aria-label"))!.match(/, with (.+)$/)![1]!;
  const name = await nameOf(first);
  const tile = page.getByRole("radio", { name: new RegExp(`^${person}`) });
  await tile.click();
  await first.click();
  await expect(page.locator("[data-tapped]")).toHaveCount(2);
  release();
  await expect(tile).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radio", { name, exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  const href = await page.getByRole("link", { name: "Continue" }).getAttribute("href");
  expect(new URLSearchParams(href!.split("?")[1]).get("staffId")).toMatch(/^[0-9a-f-]{36}$/);
});

test("the space bar on a time counts early too", async ({ page }) => {
  const release = await holdScripts(page);
  await openPicker(page);
  const first = times(page).first();
  await first.focus();
  await page.keyboard.press("Space");
  await expect(first).toHaveAttribute("data-tapped", "");
  release();
  await expect(first).toHaveAttribute("aria-checked", "true");
});

test("an early tap signs in to the demo", async ({ page }) => {
  const release = await holdScripts(page);
  await page.goto("/signin", early);
  await page.getByRole("button", { name: /Sign in as Dana/ }).click();
  release();
  await page.waitForURL((url) => url.pathname === "/dashboard/juniper-row");
});

test("an early 'Send the links' is sent, and the address stays out of the URL", async ({
  page,
}) => {
  const release = await holdScripts(page);
  await page.goto("/b/stonecrop/find", early);
  await page.getByLabel("Email").fill("early.bird@example.com");
  await page.getByRole("button", { name: "Send the links" }).click();
  release();
  await expect(
    page.getByText("If we have bookings for that email, we've sent the links."),
  ).toBeVisible();
  expect(page.url()).toMatch(/\/b\/stonecrop\/find$/);
});
