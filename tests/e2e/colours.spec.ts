// The slate palette on the live calendar: a person keeps one colour in the day, the week, the
// list and their own login; a status other than confirmed always shows as an icon or a word; the
// selected booking stands out; and the focus ring shows on the dark side menu.
import { expect, test, type Page } from "@playwright/test";
import { seriousViolations } from "./axe";

const BASE = "/dashboard/juniper-row";
// The seed is for 12 May 2026, so Thursday the 14th is a full day whatever today is.
const DAY = "2026-05-14";

let ipCounter = 20;
async function signIn(page: Page, who: RegExp, next: string) {
  ipCounter += 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `198.51.100.${ipCounter}` });
  await page.goto(`/signin?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: who }).click();
  await page.waitForURL((url) => url.pathname.startsWith(BASE));
}

const blockOf = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`, with ${name}, `) }).first();
const background = (page: Page, name: string) =>
  blockOf(page, name).evaluate((el) => getComputedStyle(el).backgroundColor);

test("a person has one colour on every calendar view and login", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/calendar?day=${DAY}`);
  const day: Record<string, string> = {};
  for (const name of ["Dana", "Marisol", "Teo", "Priya", "Jules"]) {
    if ((await page.getByRole("button", { name: new RegExp(`, with ${name}, `) }).count()) > 0) {
      day[name] = await background(page, name);
    }
  }
  // Everyone working that day has a colour of their own.
  expect(Object.keys(day).length).toBeGreaterThanOrEqual(3);
  expect(new Set(Object.values(day)).size).toBe(Object.keys(day).length);

  await page.goto(`${BASE}/calendar?day=${DAY}&view=week&staff=all`);
  await expect(page.getByRole("list", { name: "Staff colors" })).toContainText("Marisol");
  for (const [name, color] of Object.entries(day)) {
    expect(await background(page, name), `${name}, week`).toBe(color);
  }

  const theirs = await browser.newPage();
  await signIn(theirs, /Sign in as Marisol/, `${BASE}/calendar?day=${DAY}`);
  expect(await background(theirs, "Marisol")).toBe(day.Marisol);
  await theirs.close();
});

for (const path of [`calendar?day=${DAY}`, `calendar?day=${DAY}&view=week&staff=all`]) {
  test(`every status but confirmed shows on its block: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, /Sign in as Dana/, `${BASE}/${path}`);
    await expect(blockOf(page, "Marisol")).toBeVisible();
    const missing = await page.locator("button[aria-pressed]").evaluateAll((els) =>
      els
        .filter(
          (el) =>
            /(Pending payment|Completed|No-show|Canceled)$/.test(el.textContent ?? "") ||
            /, (Pending payment|Completed|No-show|Canceled)/.test(
              el.querySelector(".sr-only")?.textContent ?? "",
            ),
        )
        .filter((el) => {
          const tag = el.querySelector<HTMLElement>("[data-status]");
          return !tag || getComputedStyle(tag).display === "none" || !tag.querySelector("svg");
        })
        .map((el) => el.querySelector(".sr-only")?.textContent),
    );
    expect(missing).toEqual([]);
    // Everyone's week at once is an overview: its 20-minute blocks are under 24px, and the same
    // bookings are full size in the day, one person's week and the list (WCAG 2.5.8, equivalent).
    const overview = path.includes("staff=all");
    expect(
      (await seriousViolations(page)).filter((v) => !(overview && v.includes("target-size"))),
    ).toEqual([]);
  });
}

test("the selected booking stands out, and focus shows on the dark menu", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, /Sign in as Dana/, `${BASE}/calendar?day=${DAY}`);
  const block = blockOf(page, "Marisol");
  const plain = await block.evaluate((el) => getComputedStyle(el).boxShadow);
  await block.click();
  await expect(block).toHaveAttribute("aria-pressed", "true");
  expect(await block.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe(plain);

  const link = page
    .getByRole("complementary", { name: "Business and sections" })
    .getByRole("link", { name: "Stats" });
  await page.keyboard.press("Tab");
  await link.focus();
  const ring = await link.evaluate((el) => {
    const s = getComputedStyle(el);
    const probe = document.createElement("i");
    probe.style.color = "var(--rail-mark)";
    el.append(probe);
    const mark = getComputedStyle(probe).color;
    probe.remove();
    return { width: s.outlineWidth, style: s.outlineStyle, color: s.outlineColor, mark };
  });
  expect(ring).toMatchObject({ width: "2px", style: "solid", color: ring.mark });
});
