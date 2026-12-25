// In a real browser: a slow database shows a skeleton and then the content, a failing
// one shows a plain message with a way forward and no details, and a slot grid that can't load
// can be tried again.
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { testDatabaseUrls } from "../test-database";
import { seriousViolations } from "./axe";
import { HEADING_WIDTHS, loneLastWords } from "./headings";

let ipCounter = 230;
async function signIn(page: Page, next: string) {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `192.0.2.${ipCounter++}` });
  await page.goto(`/signin?next=${next}`);
  await page.getByRole("button", { name: /Sign in as Dana/ }).click();
  await page.waitForURL((url) => url.pathname.startsWith("/dashboard/"));
}
const LISTS = [
  { path: "bookings", table: "bookings", label: "Loading bookings", title: "Bookings" },
  { path: "clients", table: "clients", label: "Loading clients", title: "Clients" },
  { path: "services", table: "services", label: "Loading services", title: "Services" },
  { path: "staff", table: "staff", label: "Loading staff", title: "Staff" },
  { path: "stats", table: "bookings", label: "Loading stats", title: "Stats" },
  { path: "calendar", table: "services", label: "Loading the calendar", title: /\w+day, \w+ \d+/ },
];

test("slow data: a skeleton under the page's title, then the content", async ({ page }) => {
  const db = new pg.Client({ connectionString: testDatabaseUrls().adminUrl });
  await db.connect();
  await signIn(page, "/dashboard/juniper-row/hours");
  try {
    for (const l of LISTS) {
      await db.query("begin");
      await db.query(`lock table ${l.table} in access exclusive mode`);
      await page.goto(`/dashboard/juniper-row/${l.path}`, { waitUntil: "commit" });
      await expect(page.getByRole("status", { name: l.label }), l.path).toBeVisible();
      expect(await seriousViolations(page), l.path).toEqual([]);
      await db.query("rollback");
      await expect(page.getByRole("status", { name: l.label }), l.path).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1, name: l.title }), l.path).toBeVisible();
      await expect(page.locator("#main"), l.path).toHaveCount(1);
    }
  } finally {
    await db.query("rollback");
    await db.end();
  }
});

test("a failing page says so plainly and leads back; nothing of the error shows", async ({
  page,
}) => {
  const db = new pg.Client({ connectionString: testDatabaseUrls().adminUrl });
  await db.connect();
  await signIn(page, "/dashboard/juniper-row/hours");
  try {
    await db.query("revoke select on clients, services from slatehour_app");
    for (const [path, way] of [
      ["/dashboard/juniper-row/clients", "Back to today"],
      ["/b/juniper-row", "Start again"],
    ] as const) {
      const res = await page.goto(path);
      expect(res?.status(), path).toBe(500);
      const alert = page.getByRole("alert").filter({ hasText: "This page didn't load." });
      await expect(alert, path).toBeVisible();
      await expect(alert.getByRole("button", { name: "Try again" })).toBeVisible();
      await expect(alert.getByRole("link", { name: way })).toBeVisible();
      expect(await page.content(), path).not.toMatch(
        /permission denied|select "|42501|node_modules/,
      );
      expect(await seriousViolations(page), path).toEqual([]);
      for (const width of HEADING_WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        expect(await loneLastWords(page), `${path} ${width}px`).toEqual([]);
      }
    }
  } finally {
    await db.query("grant select on clients, services to slatehour_app");
    await db.end();
  }
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Juniper Row Salon" })).toBeVisible();
});

test("times that don't load can be tried again", async ({ page }) => {
  await page.goto("/b/juniper-row");
  await page
    .getByRole("link", { name: /Women's cut and style/ })
    .first()
    .click();
  let down = true;
  await page.route("**/availability?*", (r) => (down ? r.abort() : r.continue()));
  await page.getByRole("radio", { name: /^Teo/ }).click();
  const alert = page.getByRole("alert").filter({ hasText: "We couldn't load the times" });
  await expect(alert).toBeVisible();
  down = false;
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.locator('[aria-labelledby^="slots-"] [role="radio"]').first()).toBeVisible();
});
