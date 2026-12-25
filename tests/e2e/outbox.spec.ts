import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { seriousViolations } from "./axe";

// Both outbox views. The downloaded appointment.ics is compared byte for byte with the stored
// email_log.ics, read straight from the test database (as the app role, inside the tenant).

let ipCounter = 120;
async function freshAddress(page: Page) {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `198.51.100.${ipCounter++}` });
}

async function storedIcs(slug: string, emailId: string): Promise<Buffer> {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("begin");
    const t = await client.query<{ id: string }>(
      "select id from lookup.tenant_public_by_slug($1)",
      [slug],
    );
    await client.query("select set_config('app.tenant_id', $1, true)", [t.rows[0]!.id]);
    const r = await client.query<{ ics: string }>("select ics from email_log where id = $1", [
      emailId,
    ]);
    await client.query("commit");
    return Buffer.from(r.rows[0]!.ics, "utf8");
  } finally {
    await client.end();
  }
}

async function book(page: Page) {
  await freshAddress(page);
  await page.goto("/b/stonecrop");
  await page
    .getByRole("link", { name: /Short follow-up/ })
    .first()
    .click();
  // A day a few days out: early in the day today, and late, have too few times left.
  const strip = page.getByRole("radiogroup", { name: /Choose a day/ });
  await strip.locator('[role="radio"]:not([aria-disabled="true"])').nth(4).click();
  await expect(page.getByRole("status", { name: "Loading times" })).toHaveCount(0);
  await page.locator('[aria-labelledby^="slots-"] [role="radio"]').nth(5).click();
  await page.getByRole("link", { name: "Continue" }).first().click();
  await page.getByLabel("First name").fill("Hye-jin");
  await page.getByLabel("Last name").fill("Park");
  await page.getByLabel("Email").fill(`hye-jin.park${ipCounter}@example.com`);
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "You're booked" })).toBeVisible();
}

test("client view: the booking's confirmation, sandboxed, with a byte-identical ICS", async ({
  page,
}) => {
  await book(page);
  await page.getByRole("link", { name: "See the confirmation email" }).first().click();
  await expect(page).toHaveURL(/\/b\/stonecrop\/m\/[A-Za-z0-9_-]{43}\/emails$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Emails for this booking" }),
  ).toBeVisible();

  // One booking only: its confirmation, and not the business's notice.
  const rows = page.getByRole("navigation", { name: "Emails for this booking" }).getByRole("link");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Confirmed");
  await expect(page.getByText("Not sent: demo outbox only")).toBeVisible();

  const frame = page.locator("iframe");
  await expect(frame).toHaveAttribute("sandbox", "");
  await expect(frame).toHaveAttribute("srcdoc", /Hye-jin/);
  await page.getByRole("button", { name: "Plain text" }).click();
  await expect(page.locator("pre")).toContainText("Hye-jin");
  await expect(page.getByRole("table", { name: "What's inside" })).toContainText("REQUEST");
  expect(await seriousViolations(page)).toEqual([]);

  const href = await page.getByRole("link", { name: "Download" }).getAttribute("href");
  const emailId = /\/emails\/([0-9a-f-]{36})\/ics$/.exec(href!)![1]!;
  const download = await page.request.get(href!);
  expect(download.headers()["content-type"]).toBe("text/calendar; charset=utf-8");
  expect((await download.body()).equals(await storedIcs("stonecrop", emailId))).toBe(true);

  // The same email can't be fetched through the other business's path or the dashboard route.
  const token = page.url().split("/m/")[1]!.split("/")[0]!;
  expect((await page.request.get(`/b/juniper-row/m/${token}/emails/${emailId}/ics`)).status()).toBe(
    404,
  );
  expect((await page.request.get(`/api/outbox/${emailId}/ics`)).status()).toBe(404);
});

test("dashboard outbox: ledger, filter, email detail, ICS download; the other business's 404s", async ({
  page,
}) => {
  await freshAddress(page);
  await page.goto("/signin?next=/dashboard/outbox");
  await page.getByRole("button", { name: /Sign in as Dana/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Outbox" })).toBeVisible();
  const ledger = page.getByRole("navigation", { name: "Outbox" });
  await expect(ledger.getByRole("link")).toHaveCount(25);
  expect(await seriousViolations(page)).toEqual([]);

  await page
    .getByRole("navigation", { name: "Show emails of kind" })
    .getByRole("link", { name: "Canceled" })
    .click();
  await expect(page).toHaveURL(/kind=canceled/);
  await expect(ledger.getByRole("link").first()).toContainText("Canceled");
  await ledger.getByRole("link").first().click();
  const inside = page.getByRole("table", { name: "What's inside" });
  await expect(inside).toContainText("CANCEL");
  await expect(inside).toContainText("1 (was 0)");

  const href = await page.getByRole("link", { name: "Download" }).getAttribute("href");
  const emailId = /\/api\/outbox\/([0-9a-f-]{36})\/ics$/.exec(href!)![1]!;
  const download = await page.request.get(href!);
  expect((await download.body()).equals(await storedIcs("juniper-row", emailId))).toBe(true);
  expect(await seriousViolations(page)).toEqual([]);

  // A Stonecrop email ID under Dana's (Juniper Row) session.
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  let stonecropEmail: string;
  try {
    await client.query("begin");
    const t = await client.query<{ id: string }>(
      "select id from lookup.tenant_public_by_slug('stonecrop')",
    );
    await client.query("select set_config('app.tenant_id', $1, true)", [t.rows[0]!.id]);
    stonecropEmail = (await client.query<{ id: string }>("select id from email_log limit 1"))
      .rows[0]!.id;
    await client.query("commit");
  } finally {
    await client.end();
  }
  expect((await page.request.get(`/api/outbox/${stonecropEmail}/ics`)).status()).toBe(404);
  expect((await page.goto(`/dashboard/juniper-row/outbox?email=${stonecropEmail}`))!.status()).toBe(
    404,
  );
});

test("dashboard outbox on a phone: the ledger is the page; an email opens full screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await freshAddress(page);
  await page.goto("/signin?next=/dashboard/outbox");
  await page.getByRole("button", { name: /Sign in as Dana/ }).click();
  const ledger = page.getByRole("navigation", { name: "Outbox" });
  await expect(ledger).toBeVisible();
  await expect(page.locator("iframe")).toBeHidden();
  await ledger.getByRole("link").nth(2).click();
  await expect(page.locator("iframe")).toBeVisible();
  await expect(ledger).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: "Outbox" })).toHaveCount(1);
  await page.getByRole("link", { name: "Back to outbox" }).click();
  await expect(ledger).toBeVisible();
});
