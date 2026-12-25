// Every page, on a phone and a desktop: no serious or critical axe finding,
// no heading ending on one lone word at five widths, nothing scrolling sideways, one h1.
import { expect, test, type ConsoleMessage, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { createDatabase } from "../../src/lib/db/client";
import { bookings } from "../../src/lib/db/schema";
import { stableUuid } from "../../src/lib/seed/random";
import { testDatabaseUrls } from "../test-database";
import { seriousViolations } from "./axe";
import { HEADING_WIDTHS, loneLastWords } from "./headings";
import { OWNER_PAGES, PUBLIC_PAGES, STAFF_PAGES } from "./routes";

const TENANTS = [
  { slug: "juniper-row", service: "mens-cut", staff: "dana", owner: /Sign in as Dana/ },
  { slug: "stonecrop", service: "follow-up", staff: "hannah", owner: /Sign in as Hannah/ },
];

async function look(page: Page, path: string) {
  const problems: string[] = [];
  // Playwright's trace recorder tries to run in the emails' script-free frames. That it can't is
  // right, and the message is its own: a plain visit doesn't log it.
  const recorder = /^Blocked script execution in 'about:srcdoc'/;
  const onConsole = (m: ConsoleMessage) => {
    if (["error", "warning"].includes(m.type()) && !recorder.test(m.text()))
      problems.push(`console: ${m.text()}`);
  };
  page.on("console", onConsole);
  await page.setViewportSize({ width: 1280, height: 900 });
  const res = await page.goto(path);
  await page.waitForLoadState("networkidle");
  page.off("console", onConsole);
  if (res!.status() !== 200) problems.push(`status ${res!.status()}`);
  const h1 = await page.locator("h1").count();
  // The styleguide shows whole pages' pieces, headings included.
  if (h1 !== 1 && path !== "/styleguide") problems.push(`${h1} h1 headings`);
  problems.push(...(await seriousViolations(page)));
  for (const width of [...HEADING_WIDTHS, 375]) {
    await page.setViewportSize({ width, height: 900 });
    for (const h of await loneLastWords(page)) problems.push(`${width}px lone word: ${h}`);
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    if (over > 0) problems.push(`${width}px scrolls ${over}px sideways`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  problems.push(...(await seriousViolations(page)).map((v) => `390px ${v}`));
  return problems.map((p) => `${path}: ${p}`);
}

test("Slatehour's own pages", async ({ page }) => {
  test.setTimeout(120_000);
  const found: string[] = [];
  for (const path of PUBLIC_PAGES.filter((r) => !r.includes("[")))
    found.push(...(await look(page, path)));
  expect(found).toEqual([]);
});

for (const [i, t] of TENANTS.entries()) {
  test(`${t.slug}: the booking pages`, async ({ page }) => {
    test.setTimeout(120_000);
    const service = stableUuid(`${t.slug}/service/${t.service}`);
    await page.goto(`/b/${t.slug}/book/${service}`);
    await page.locator('[aria-labelledby^="slots-"] [role="radio"]').first().click();
    const details = await page.getByRole("link", { name: "Continue" }).first().getAttribute("href");
    const found: string[] = [];
    for (const path of [
      `/b/${t.slug}`,
      `/b/${t.slug}/book/${service}`,
      details!,
      `/b/${t.slug}/find`,
      `/b/${t.slug}/m/${"x".repeat(43)}`,
    ]) {
      found.push(...(await look(page, path)));
    }
    expect(found).toEqual([]);
  });

  test(`${t.slug}: every dashboard page`, async ({ page }) => {
    test.setTimeout(240_000);
    const db = createDatabase(testDatabaseUrls().adminUrl, { max: 1 });
    const person = stableUuid(`${t.slug}/staff/${t.staff}`);
    const [b] = await db.withTenant(stableUuid(`${t.slug}/tenant`), (tx) =>
      tx.select().from(bookings).where(eq(bookings.staffId, person)).limit(1),
    );
    await db.end();
    const ids: Record<string, string> = {
      "/dashboard/[slug]/bookings/[id]": b!.id,
      "/dashboard/[slug]/clients/[id]": b!.clientId,
      "/dashboard/[slug]/services/[id]": b!.serviceId,
      "/dashboard/[slug]/staff/[id]": person,
    };
    await page.setExtraHTTPHeaders({ "x-forwarded-for": `192.0.2.${240 + i}` });
    await page.goto(`/signin?next=/dashboard/${t.slug}`);
    await page.getByRole("button", { name: t.owner }).click();
    await page.waitForURL((url) => url.pathname.startsWith("/dashboard/"));
    const found: string[] = [];
    for (const route of [...STAFF_PAGES, ...OWNER_PAGES]) {
      found.push(
        ...(await look(page, route.replace("[slug]", t.slug).replace("[id]", ids[route] ?? ""))),
      );
    }
    expect(found).toEqual([]);
  });
}

test("Slatehour's own pages are built ahead, so they are there at once", async ({ request }) => {
  for (const path of ["/", "/terms", "/privacy", "/styleguide"]) {
    const h = (await request.get(path)).headers();
    expect(h["x-nextjs-prerender"], path).toContain("1");
    expect(h["cache-control"], path).not.toContain("no-store");
  }
});

test("on a tablet Stonecrop's name stays in its own column", async ({ page }) => {
  for (const width of [768, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/b/stonecrop");
    const right = await page.getByRole("heading", { level: 1 }).evaluate((h) => {
      const range = document.createRange();
      range.selectNodeContents(h);
      return range.getBoundingClientRect().right;
    });
    const visits = await page.getByRole("region", { name: "What kind of visit?" }).boundingBox();
    expect(right, `at ${width}`).toBeLessThanOrEqual(visits!.x);
  }
});

test("on a phone, nothing that gets the focus hides behind the dashboard's tab bar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.241" });
  await page.goto("/signin?next=/dashboard/juniper-row/bookings");
  await page.getByRole("button", { name: /Sign in as Dana/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Bookings" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  let looked = 0;
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press("Tab");
    const below = await page.evaluate(() => {
      const bar = document.querySelector("[data-tab-bar]")!;
      const el = document.activeElement;
      if (!el || el === document.body || bar.contains(el)) return null;
      return el.getBoundingClientRect().bottom - bar.getBoundingClientRect().top;
    });
    if (below === null) continue;
    looked += 1;
    expect(below).toBeLessThanOrEqual(1);
  }
  expect(looked).toBeGreaterThan(15);
});
