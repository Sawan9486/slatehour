import { expect, test } from "@playwright/test";
import { seriousViolations } from "./axe";

const TENANTS = [
  {
    slug: "juniper-row",
    name: "Juniper Row Salon",
    intro: /small salon on Pennant Street/,
    address: /2213 Pennant Street/,
    accent: "rgb(180, 59, 40)",
  },
  {
    slug: "stonecrop",
    name: "Stonecrop Physical Therapy",
    intro: /One-on-one physical therapy/,
    address: /4410 SE Larkspur Avenue/,
    accent: "rgb(15, 110, 106)",
  },
];

for (const t of TENANTS) {
  test.describe(`/b/${t.slug}`, () => {
    test("shows the tenant's name, intro, address, hours and policy, links in its accent", async ({
      page,
    }) => {
      const response = await page.goto(`/b/${t.slug}`);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.name);
      await expect(page.getByText(t.intro)).toBeVisible();
      await expect(page.getByText(t.address).first()).toBeVisible();
      await expect(page.getByRole("link", { name: /Get directions/ })).toHaveCSS("color", t.accent);
      await expect(page.getByRole("table", { name: "Hours" })).toBeVisible();
      await expect(page.getByText("Changes and cancellations")).toBeVisible();
      await expect(page).toHaveTitle(new RegExp(t.name));
    });

    test("axe: no serious or critical issues", async ({ page }) => {
      await page.goto(`/b/${t.slug}`);
      expect(await seriousViolations(page)).toEqual([]);
    });
  });
}

test("Juniper Row is a cover and a price board grouped by category", async ({ page }) => {
  await page.goto("/b/juniper-row");
  await expect(page.locator("[data-cover]")).toHaveCount(1);
  for (const group of ["Cut and style", "Color", "Skin and brows"]) {
    await expect(page.getByRole("heading", { level: 3, name: group })).toBeVisible();
  }
  const row = page.getByRole("link", { name: /Balayage/ });
  await expect(row).toContainText("$245");
  await expect(row).toContainText("Deposit $60 at booking");
  await expect(row).toHaveAttribute("href", /^\/b\/juniper-row\/book\/[0-9a-f-]{36}$/);
  // Mon and Sun closed, Tue to Fri 10 to 7, Sat 9 to 5 (DEMO_DATA.md).
  const hours = page.getByRole("table", { name: "Hours" });
  await expect(hours).toContainText("Tuesday – Friday10:00 AM – 7:00 PM");
  await expect(page.getByText("What kind of visit?")).toHaveCount(0);
});

test("Stonecrop is a split layout with numbered visit types, no cover", async ({ page }) => {
  await page.goto("/b/stonecrop");
  await expect(page.locator("[data-cover]")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "What kind of visit?" })).toBeVisible();
  const list = page.getByRole("list").filter({ hasText: "Initial evaluation" });
  await expect(list.getByRole("listitem")).toHaveCount(7);
  await expect(list.getByRole("link").first()).toContainText("1. Initial evaluation");
  await expect(page.getByRole("link", { name: "Book an initial evaluation." })).toBeVisible();
  await expect(page.getByText("Ben, DPT")).toBeVisible();
  await expect(page.getByText("Sam, LMT")).toBeVisible();
  await expect(page.getByRole("table", { name: "Hours" })).toContainText(
    "Monday – Thursday7:00 AM – 7:00 PM",
  );
  await expect(
    page.getByText("Demo clinic. No health information is collected or stored."),
  ).toBeVisible();
});

test.describe("unknown, malformed and reserved slugs", () => {
  for (const path of [
    "/b/no-such-business",
    "/b/Not_A_Slug!",
    "/b/dashboard",
    "/b/api",
    "/nowhere",
  ]) {
    test(`${path} is a styled 404`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(404);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
      await expect(page.getByRole("link", { name: /Juniper Row/ })).toBeVisible();
      // No tenant styling leaks onto the 404.
      await expect(page.locator("[data-tenant]")).toHaveCount(0);
    });
  }

  test("axe on the 404: no serious or critical issues", async ({ page }) => {
    await page.goto("/b/no-such-business");
    expect(await seriousViolations(page)).toEqual([]);
  });
});
