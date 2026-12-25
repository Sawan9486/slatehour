// The page is on screen before its scripts run. A tap in that moment must count: the times, days
// and people of the picker, the sign-in rows, the pay button and the find form. The scripts are
// held back here until the tap is made, as on a slow phone, so every tap is an early one.
//
// There is a state in between, too: React listens already, but still waits for a script file before
// it can work the page. It then stops a click before it gets anywhere. The second half of this
// file holds back just that one script file.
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

/**
 * Holds back only the script files that contain `marker`: React starts and waits for them. Also
 * counts what a tap on a data-early control does on the window.
 */
async function holdPart(page: Page, marker: string) {
  let release = () => {};
  const go = new Promise<void>((resolve) => (release = resolve));
  let held = 0;
  await page.addInitScript(() => {
    const w = window as unknown as { __seen: { capture: number; bubble: number } };
    w.__seen = { capture: 0, bubble: 0 };
    // The visitor's own taps only, not the ones handed over later.
    const isControl = (e: Event) =>
      e.isTrusted && (e.target as Element).closest("[data-early]") !== null;
    addEventListener("click", (e) => isControl(e) && (w.__seen.capture += 1), true);
    addEventListener("click", (e) => isControl(e) && (w.__seen.bubble += 1));
  });
  await page.route("**/_next/static/**/*.js*", async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (body.includes(marker)) {
      held += 1;
      await go;
    }
    await route.fulfill({ response, body }).catch(() => {});
  });
  return {
    release: () => release(),
    /** React listens on the page, and a file it needs is still missing. */
    async started() {
      await expect
        .poll(() =>
          page.evaluate(() => Object.keys(document).some((k) => k.startsWith("__reactContainer"))),
        )
        .toBe(true);
      expect(held).toBeGreaterThan(0);
    },
    seen: () =>
      page.evaluate(
        () => (window as unknown as { __seen: { capture: number; bubble: number } }).__seen,
      ),
  };
}
/** What marks the state: the click came in, and React let it go no further. */
const STOPPED = { capture: 1, bubble: 0 };

test("in between: a time tapped while React waits for the picker's script is chosen", async ({
  page,
}) => {
  const part = await holdPart(page, "Choose a day");
  await openPicker(page);
  await part.started();
  const tapped = times(page).last();
  await tapped.click();
  expect(await part.seen()).toEqual(STOPPED);
  await expect(tapped).toHaveAttribute("data-tapped", "");
  part.release();
  await expect(tapped).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("[data-tapped]")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Continue" })).toBeVisible();
});

test("in between: the last of three taps on a day and times wins", async ({ page }) => {
  const part = await holdPart(page, "Choose a day");
  await openPicker(page);
  await part.started();
  await times(page).last().click();
  const day = openDays(page).nth(2);
  const label = (await day.getAttribute("aria-label"))!;
  await openDays(page).nth(1).click();
  await day.click();
  await expect(page.locator("[data-tapped]")).toHaveCount(1);
  part.release();
  await expect(day).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(label);
  await expect(times(page).and(page.locator('[aria-checked="true"]'))).toHaveCount(0);
});

test("in between: 'Send the links' goes out once", async ({ page }) => {
  const part = await holdPart(page, "Send the links");
  let sent = 0;
  page.on("request", (r) => {
    if (r.method() === "POST") sent += 1;
  });
  await page.goto("/b/stonecrop/find", early);
  await part.started();
  await page.getByLabel("Email").fill("between.bird@example.com");
  await page.getByRole("button", { name: "Send the links" }).click();
  await expect(page.locator("form[data-tapped]")).toHaveCount(1);
  expect(sent).toBe(0);
  part.release();
  await expect(
    page.getByText("If we have bookings for that email, we've sent the links."),
  ).toBeVisible();
  expect(sent).toBe(1);
  expect(page.url()).toMatch(/\/b\/stonecrop\/find$/);
});

test("a normal tap on 'Send the links' and on a sign-in row runs once", async ({ page }) => {
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") posts.push(new URL(r.url()).pathname);
  });
  await page.goto("/b/stonecrop/find", { waitUntil: "networkidle" });
  await page.getByLabel("Email").fill("normal.bird@example.com");
  await page.getByRole("button", { name: "Send the links" }).click();
  await expect(
    page.getByText("If we have bookings for that email, we've sent the links."),
  ).toBeVisible();
  await page.goto("/signin", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Sign in as Dana/ }).click();
  await page.waitForURL((url) => url.pathname === "/dashboard/juniper-row");
  await page.waitForLoadState("networkidle");
  expect(posts).toEqual(["/b/stonecrop/find", "/api/auth/sign-in/demo"]);
});
