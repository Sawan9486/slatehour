// Against the running app. Named to run last: it puts both demo businesses back for
// today's real date, which the other files' seed (May 2026) isn't.
import { expect, test, type Page } from "@playwright/test";
import { E2E_CRON_SECRET } from "./fake-razorpay";

let ipCounter = 200;
test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `192.0.2.${ipCounter++}` });
});
async function signIn(page: Page, who: RegExp, next: string) {
  await page.goto(`/signin?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: who }).click();
  await page.waitForURL((url) => url.pathname.startsWith("/dashboard/"));
}

test("the demo banner is on every page, once, with the outbox wording", async ({ page }) => {
  const notice = page.getByRole("complementary", { name: "Demo notice" });
  const check = async (path: string) => {
    await page.goto(path);
    await expect(notice, path).toHaveCount(1);
    await expect(notice, path).toContainText(
      "Demo with fictional businesses. No real payments. Emails go to the demo outbox, not to inboxes.",
    );
  };
  for (const path of [
    "/",
    "/signin",
    "/styleguide",
    "/b/juniper-row",
    "/b/stonecrop",
    "/b/stonecrop/find",
    "/b/juniper-row/m/not-a-token",
    "/b/no-such-business",
    "/no-such-page",
  ]) {
    await check(path);
  }
  await signIn(page, /Sign in as Hannah/, "/dashboard/stonecrop");
  for (const path of ["", "/calendar", "/outbox", "/billing", "/settings", "/nothing-here"]) {
    await check(`/dashboard/stonecrop${path}`);
  }
});

test("the nightly reset undoes what an owner did, and they stay signed in", async ({
  page,
  request,
}) => {
  await signIn(page, /Sign in as Dana/, "/dashboard/juniper-row/settings");
  await page.getByLabel("Intro (optional)").fill("A visitor was here.");
  await page.getByLabel(/^Accent color/).fill("#24507a");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.").first()).toBeVisible();
  await page.goto("/b/juniper-row");
  await expect(page.getByText("A visitor was here.")).toBeVisible();

  const res = await request.post("/api/cron/reset-demo", {
    headers: { authorization: `Bearer ${E2E_CRON_SECRET}` },
    timeout: 60_000,
  });
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ ok: true, processed: 2, more: false });

  await page.reload();
  await expect(page.getByText("A visitor was here.")).toHaveCount(0);
  await page.goto("/dashboard/juniper-row/settings");
  await expect(page.getByLabel(/^Accent color/)).toHaveValue("#b43b28");
  // This week is busy, on the real date.
  await page.goto("/dashboard/juniper-row/calendar?view=week&staff=all");
  expect(await page.locator("button[aria-pressed]").count()).toBeGreaterThan(40);
  await page.goto("/dashboard/juniper-row/billing");
  await expect(page.getByText("You’re on Studio.")).toBeVisible();
  await page.goto("/dashboard/juniper-row/outbox");
  await expect(page.getByText(/^Reset demo ran (just now|1 min ago)$/)).toBeVisible();
});
