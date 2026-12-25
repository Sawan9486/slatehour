// In a real browser: settings change the booking page, an accent too light to read is
// refused with one that works, uploads are cleaned and served as pictures only, and the page is
// closed to staff. Juniper Row is put back after each test.
import { expect, test, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import pg from "pg";
import { createDatabase, type Database } from "../../src/lib/db/client";
import { tenantPublicBySlug } from "../../src/lib/db/lookup";
import { tenants } from "../../src/lib/db/schema";
import { testDatabaseUrls } from "../test-database";
import { seriousViolations } from "./axe";
import { HEADING_WIDTHS, loneLastWords } from "./headings";

const SETTINGS = "/dashboard/juniper-row/settings";
let db: Database;
let before: typeof tenants.$inferSelect;
test.beforeAll(async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const { id } = (await tenantPublicBySlug(pool, "juniper-row"))!;
  await pool.end();
  db = createDatabase(testDatabaseUrls().adminUrl, { max: 1 });
  before = (await db.withTenant(id, (tx) => tx.select().from(tenants)))[0]!;
});
test.afterEach(async () => {
  await db.withTenant(before.id, (tx) =>
    tx.update(tenants).set(before).where(eq(tenants.id, before.id)),
  );
});
test.afterAll(async () => {
  await db.end();
});

let ipCounter = 150;
async function signIn(page: Page, who: RegExp, next: string) {
  ipCounter += 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.113.${ipCounter}` });
  await page.goto(`/signin?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: who }).click();
  await page.waitForURL((url) => url.pathname.startsWith("/dashboard/juniper-row"));
}
const save = (page: Page) => page.getByRole("button", { name: "Save settings" }).click();

test("details, intro and policy reach the booking page", async ({ page }) => {
  await signIn(page, /Sign in as Dana/, SETTINGS);
  for (const width of HEADING_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect(await loneLastWords(page), `${width}px`).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `${width}px scrolls sideways`,
    ).toBe(true);
  }
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByLabel("Phone (optional)").fill("555");
  await page.getByLabel("ZIP code").fill("787");
  await save(page);
  await expect(page.getByText("Enter a US phone number, such as (512) 555-0147.")).toBeVisible();
  await expect(page.getByText("Enter a ZIP code.")).toBeVisible();
  // What was typed is still there.
  await expect(page.getByLabel("ZIP code")).toHaveValue("787");
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByLabel("Phone (optional)").fill("(512) 555-0199");
  await page.getByLabel("ZIP code").fill("78703");
  await page.getByLabel("Intro (optional)").fill("Two chairs and a kettle.");
  await page.getByLabel(/Clients can change or cancel online until/).fill("12");
  await save(page);
  await expect(page.getByText("Settings saved.").first()).toBeVisible();

  await page.goto("/b/juniper-row");
  await expect(page.getByText("Two chairs and a kettle.")).toBeVisible();
  await expect(page.getByRole("link", { name: "(512) 555-0199" })).toBeVisible();
  await expect(page.getByText(/up to 12 hours before/)).toBeVisible();
  await expect(page.getByText(/78703/).first()).toBeVisible();
});

test("an accent too light to read is refused, and the shade offered works", async ({ page }) => {
  await signIn(page, /Sign in as Dana/, SETTINGS);
  const accent = page.getByLabel(/^Accent color/);
  await accent.fill("#ffb52e");
  await expect(page.getByText(/That color is too light to read on your page\./)).toBeVisible();
  // The server refuses it too.
  await save(page);
  await expect(page.getByRole("alert").filter({ hasText: "highlighted" })).toBeVisible();
  await page.getByRole("button", { name: /^Use #/ }).click();
  const offered = await accent.inputValue();
  await expect(page.getByText(/too light to read/)).toHaveCount(0);
  await save(page);
  await expect(page.getByText("Settings saved.").first()).toBeVisible();
  await page.goto("/b/juniper-row");
  expect(
    await page
      .locator("[data-tenant]")
      .evaluate((el) => getComputedStyle(el).getPropertyValue("--tenant-accent").trim()),
  ).toBe(offered);
  expect(await seriousViolations(page)).toEqual([]);
});

test("saving after signing out in another tab says so where it can be seen", async ({ page }) => {
  await signIn(page, /Sign in as Dana/, SETTINGS);
  await page.context().clearCookies();
  await save(page);
  const problem = page.getByRole("alert").filter({ hasText: "Your session ended. Sign in again." });
  await expect(problem).toBeInViewport();
  await expect(problem).toBeFocused();
});

const HOSTILE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" onload="alert(1)">
  <script>document.title = "pwned"</script>
  <foreignObject><iframe src="https://evil.example"></iframe></foreignObject>
  <image href="data:image/svg+xml;base64,PHN2Zz4="/><use href="https://evil.example/a.svg#x"/>
  <circle cx="16" cy="16" r="12" fill="teal" onclick="alert(1)"/></svg>`;

test("an uploaded SVG is cleaned, shown as a picture, and can run nothing", async ({
  page,
  request,
}) => {
  await signIn(page, /Sign in as Dana/, SETTINGS);
  const file = page.getByLabel("Choose a logo");
  await file.setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(HOSTILE),
  });
  await page.getByRole("button", { name: "Upload logo" }).click();
  await expect(page.getByText(/its name says something else/)).toBeVisible();

  await file.setInputFiles({
    name: "logo.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(HOSTILE),
  });
  await page.getByRole("button", { name: "Upload logo" }).click();
  await expect(page.getByText(/Some parts of the SVG aren't allowed/).first()).toBeVisible();
  const src = (await page.getByRole("img", { name: "Logo in use" }).getAttribute("src"))!;
  expect(src).toMatch(/^\/b\/juniper-row\/media\/logo-[0-9a-f-]+\.svg$/);

  const res = await request.get(src);
  expect(res.headers()).toMatchObject({
    "content-type": "image/svg+xml",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
  });
  expect(await res.text()).not.toMatch(
    /script|foreignObject|iframe|onload|onclick|href|evil|data:/,
  );
  // Another business's address for the same file is a 404.
  expect((await request.get(src.replace("juniper-row", "stonecrop"))).status()).toBe(404);
  expect((await request.get("/b/juniper-row/media/logo.svg")).status()).toBe(404);

  await page.goto("/b/juniper-row");
  await expect(page.locator(`header img[src="${src}"]`)).toBeVisible();
  // The favicon and the share card are drawn from it.
  for (const path of ["icon", "opengraph-image"]) {
    const link = await page.locator(`link[href*="/${path}"], meta[content*="/${path}"]`).first();
    const url = (await link.getAttribute("href")) ?? (await link.getAttribute("content"));
    const picture = await request.get(new URL(url!, page.url()).pathname);
    expect(picture.status(), path).toBe(200);
    expect(picture.headers()["content-type"], path).toBe("image/png");
  }

  await page.goto(SETTINGS);
  await page.getByRole("button", { name: "Remove logo" }).click();
  await expect(page.getByText("Logo removed.").first()).toBeVisible();
  expect((await request.get(src)).status()).toBe(404);
});

test("staff can't open Settings", async ({ page }) => {
  await signIn(page, /Sign in as Marisol/, "/dashboard/juniper-row/hours");
  await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
  expect((await page.goto(SETTINGS))?.status()).toBe(404);
});
