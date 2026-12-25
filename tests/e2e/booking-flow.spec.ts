import { expect, test, type Page } from "@playwright/test";
import { seriousViolations } from "./axe";

// The e2e database is seeded for 12 May 2026 and the server runs on the real clock, so the next
// two weeks are open. Each test books from its own address (the booking limit counts per address).

let ipCounter = 10;
async function fromOwnAddress(page: Page) {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `198.51.100.${ipCounter++}` });
}

/** Picks the n-th time of the first open day and continues to the details step. */
async function toDetails(page: Page, slug: string, service: RegExp, n = 0, onePerson = false) {
  await page.goto(`/b/${slug}`);
  await page.getByRole("link", { name: service }).first().click();
  if (onePerson) {
    // The first person with times, so "anyone" can't hand the time to someone else.
    const people = page.getByRole("radiogroup", { name: "Who would you like to see?" });
    await people.locator('[role="radio"]:not([aria-disabled="true"])').nth(1).click();
    await expect(page.getByRole("status", { name: "Loading times" })).toHaveCount(0);
  }
  await page.locator('[aria-labelledby^="slots-"] [role="radio"]').nth(n).click();
  await page.getByRole("link", { name: "Continue" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Your details" })).toBeVisible();
  return new URL(page.url());
}

async function fill(page: Page, first = "Lena", email = "lena.ortiz4@example.com") {
  await page.getByLabel("First name").fill(first);
  await page.getByLabel("Last name").fill("Ortiz");
  await page.getByLabel("Email").fill(email);
}

test.beforeEach(async ({ page }) => fromOwnAddress(page));

test("errors: a summary that takes focus and links to each field; values are kept", async ({
  page,
}) => {
  await toDetails(page, "juniper-row", /Men's cut/);
  await page.getByLabel("Email").fill("lena@");
  await page.getByLabel(/Phone/).fill("555-0142");
  await page.getByRole("button", { name: "Book appointment" }).click();
  const summary = page.getByRole("heading", { name: "There are 4 problems" });
  await expect(summary).toBeVisible();
  await expect(page.locator(":focus")).toContainText("There are 4 problems");
  await expect(page.getByLabel("Email")).toHaveValue("lena@");
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("link", { name: "Enter your last name." }).click();
  await expect(page.getByLabel("Last name")).toBeFocused();
  expect(await seriousViolations(page)).toEqual([]);
});

test("books, ignoring a price, status, duration, end time and tenant sent with the form", async ({
  page,
}) => {
  const details = await toDetails(page, "stonecrop", /Short follow-up/);
  await fill(page);
  await page.evaluate(() => {
    const form = document.querySelector("form")!;
    for (const [name, value] of Object.entries({
      priceCents: "1",
      depositCents: "0",
      durationMin: "300",
      endAt: "2030-01-01T00:00:00Z",
      status: "canceled",
      tenantId: "00000000-0000-4000-8000-000000000000",
      slug: "juniper-row",
    })) {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = value;
      form.append(input);
    }
  });
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(page).toHaveURL(/\/b\/stonecrop\/confirmed\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: "You're booked" })).toBeVisible();
  const card = page.getByRole("article", { name: "Appointment at Stonecrop Physical Therapy" });
  await expect(card.getByText("Confirmed")).toBeVisible();
  await expect(card.getByText("Short follow-up")).toBeVisible();
  // 30 minutes, from the service row: the end is the start plus 30.
  const start = new Date(details.searchParams.get("start")!);
  const clock = (d: Date) =>
    d.toLocaleTimeString("en-US", {
      timeZone: "America/Los_Angeles",
      hour: "numeric",
      minute: "2-digit",
    });
  await expect(card).toContainText(
    `${clock(start)} – ${clock(new Date(start.getTime() + 30 * 60_000))}`,
  );
  // The manage and email links carry a token; the page's referrer policy keeps it in.
  await expect(card.getByRole("link", { name: "Manage booking" })).toHaveAttribute(
    "href",
    /^\/b\/stonecrop\/m\/[A-Za-z0-9_-]{43}$/,
  );
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  expect(await seriousViolations(page)).toEqual([]);

  // Another browser (no cookie) sees nothing about the booking.
  const other = await page.context().browser()!.newPage();
  await other.goto(page.url());
  await expect(other.getByRole("heading", { name: "This confirmation has closed" })).toBeVisible();
  await expect(other.getByText("Short follow-up")).toHaveCount(0);
  await other.close();
});

test("just taken: struck through, then the nearest times; the picker keeps it hidden", async ({
  page,
  browser,
}) => {
  const details = await toDetails(page, "juniper-row", /Women's cut/, 0, true);
  const taken = details.searchParams.get("start")!;
  const serviceId = details.searchParams.get("serviceId")!;

  // Someone else books the same time first, from another browser.
  const rival = await browser.newPage({
    extraHTTPHeaders: { "x-forwarded-for": "198.51.100.250" },
  });
  await rival.goto(details.toString());
  await fill(rival, "Mara", "mara.quist@example.com");
  await rival.getByRole("button", { name: "Book appointment" }).click();
  await expect(rival).toHaveURL(/confirmed/);
  await rival.close();

  await fill(page);
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(
    page.getByRole("heading", {
      name: "That time was just booked. Here are the nearest open times.",
    }),
  ).toBeVisible();
  await expect(page.getByText(/is taken\./)).toBeVisible();
  await expect(page.locator(".line-through")).toHaveCount(1);
  await expect(page.getByText(/is taken\./)).toHaveCount(0, { timeout: 5000 });
  const choices = page.getByRole("radio");
  await expect(choices).toHaveCount(3);
  expect(await seriousViolations(page)).toEqual([]);

  // A stale answer (as the 30-second cache could give) still lists the taken time: hidden.
  await page.route("**/api/t/juniper-row/availability?*", async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      json: {
        timezone: "America/Chicago",
        slots: [{ start: taken, staffId: url.searchParams.get("staffId"), staffName: "Someone" }],
      },
    });
  });
  await page.getByRole("link", { name: "Choose another time" }).click();
  await expect(page).toHaveURL(new RegExp(`/book/${serviceId}`));
  const takenTicket = page.locator('[aria-labelledby^="slots-"] [role="radio"]', {
    hasText: new Date(taken)
      .toLocaleTimeString("en-US", {
        timeZone: "America/Chicago",
        hour: "numeric",
        minute: "2-digit",
      })
      .replace(/ [AP]M$/, ""),
  });
  // The picker comes back on the same person, whose times it fetches: the stale answer.
  await expect(page.getByRole("status", { name: "Loading times" })).toHaveCount(0);
  await expect(takenTicket).toHaveCount(0);

  // Back on the details step, an alternative books.
  await page.unroute("**/api/t/juniper-row/availability?*");
  await page.goBack();
  await page.goto(details.toString());
  await fill(page);
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(page.getByRole("heading", { name: /just booked/ })).toBeVisible();
  await page.getByRole("radio").first().check();
  await page.getByRole("button", { name: "Book this time" }).click();
  await expect(page).toHaveURL(/confirmed/);
});
