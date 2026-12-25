// Sign-in in a real browser against the production build: demo sign-in, the dashboard
// placeholder, sign-out, redirects, tenant IDs planted in the request, the rate-limit message,
// axe at phone and desktop width, and (last) that nothing left this machine meanwhile.
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { tenantPublicBySlug } from "../../src/lib/db/lookup";

test.describe.configure({ mode: "serial" });

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.impact}: ${v.id} ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}

let ipCounter = 10;
/** Each test signs in from its own address (local mode trusts a single x-forwarded-for). */
async function freshAddress(page: Page, extra: Record<string, string> = {}) {
  ipCounter += 1;
  const ip = `203.0.113.${ipCounter}`;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": ip, ...extra });
  return ip;
}

async function signInAs(page: Page, label: RegExp, next?: string) {
  await page.goto(next ? `/signin?next=${encodeURIComponent(next)}` : "/signin");
  await page.getByRole("button", { name: label }).click();
}

let stonecropId = "";
test.beforeAll(async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    stonecropId = (await tenantPublicBySlug(pool, "stonecrop"))!.id;
  } finally {
    await pool.end();
  }
});

/** The business named at the top of the dashboard's rail (desktop widths). */
const business = (page: import("@playwright/test").Page) =>
  page.getByRole("complementary", { name: "Business and sections" }).locator("p").first();

test("signed out, /dashboard goes to /signin", async ({ page }) => {
  await freshAddress(page);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/signin\?next=(%2F|\/)dashboard$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in to Slatehour");
});

for (const width of [375, 1280]) {
  test(`axe on /signin and /dashboard at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await freshAddress(page);
    await page.goto("/signin");
    expect(await seriousViolations(page)).toEqual([]);
    await signInAs(page, /Sign in as Dana/);
    await expect(page).toHaveURL(/\/dashboard\/juniper-row$/);
    expect(await seriousViolations(page)).toEqual([]);
  });
}

test("signs in with the keyboard only, shows the business, person and role, and signs out", async ({
  page,
  context,
}) => {
  await freshAddress(page);
  await page.goto("/signin");
  const rows = page.getByRole("button", { name: /^Sign in as / });
  await expect(rows).toHaveText([
    "Sign in as Dana (owner, Juniper Row)",
    "Sign in as Marisol (staff, Juniper Row)",
    "Sign in as Hannah (owner, Stonecrop)",
  ]);
  // Tab to Marisol's row and press Enter.
  for (let i = 0; i < 20; i += 1) {
    await page.keyboard.press("Tab");
    if (await rows.nth(1).evaluate((el) => el === document.activeElement)) break;
  }
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/dashboard\/juniper-row$/);
  await expect(business(page)).toHaveText("Juniper Row Salon");
  await expect(page.getByText("Marisol, staff")).toBeVisible();

  const cookies = await context.cookies();
  const session = cookies.find((c) => c.name.endsWith("session_token"));
  expect(session).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/", secure: false });

  await page.getByRole("button", { name: "Sign out" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/signin$/);
  expect((await context.cookies()).some((c) => c.name.endsWith("session_token"))).toBe(false);

  // Put the old cookie back: the session is gone, so it's refused.
  await context.addCookies([session!]);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/signin\?next=(%2F|\/)dashboard$/);
});

test("Hannah sees Stonecrop", async ({ page }) => {
  await freshAddress(page);
  await signInAs(page, /Sign in as Hannah/);
  await expect(page).toHaveURL(/\/dashboard\/stonecrop$/);
  await expect(business(page)).toHaveText("Stonecrop Physical Therapy");
  await expect(page.getByText("Hannah, owner")).toBeVisible();
});

test("a Stonecrop ID in the query, body, a header and a cookie doesn't change Dana's dashboard", async ({
  page,
  context,
}) => {
  expect(stonecropId).toMatch(/^[0-9a-f-]{36}$/);
  await freshAddress(page);
  await signInAs(page, /Sign in as Dana/);
  await expect(page).toHaveURL(/\/dashboard\/juniper-row$/);

  await freshAddress(page, { "x-tenant-id": stonecropId, "x-tenant": "stonecrop" });
  await context.addCookies(
    ["tenant_id", "tenantId", "tenant"].map((name) => ({
      name,
      value: stonecropId,
      domain: "localhost",
      path: "/",
    })),
  );
  await page.goto(`/dashboard?tenant=${stonecropId}&tenantId=${stonecropId}&slug=stonecrop`);
  await expect(page).toHaveURL(/\/dashboard\/juniper-row$/);
  await expect(business(page)).toHaveText("Juniper Row Salon");
  await expect(page.getByText(/Stonecrop/)).toHaveCount(0);

  // Another business's address is a 404, for every section and the outbox.
  for (const path of ["", "/calendar", "/outbox", "/stats"]) {
    expect((await page.goto(`/dashboard/stonecrop${path}`))!.status()).toBe(404);
  }

  const posted = await page.request.post(`/dashboard/juniper-row?tenantId=${stonecropId}`, {
    form: { tenantId: stonecropId, tenant: "stonecrop" },
    headers: { "x-tenant-id": stonecropId },
  });
  const html = await posted.text();
  // A POST to the page either renders it (still Juniper Row) or is refused; never Stonecrop.
  // (The payload also carries the 404 template, which links to both businesses: check the rail.)
  const rail = html.match(
    /aria-label="Business and sections"[^>]*>\s*<div[^>]*>\s*<p[^>]*>(.*?)<\/p>/,
  )?.[1];
  if (posted.ok()) expect(rail?.replace(/<[^>]+>/g, "")).toBe("Juniper Row Salon");
});

for (const evil of [
  "//evil.example",
  "/\\evil.example",
  "https://evil.example",
  "%2F%2Fevil.example",
  "javascript:alert(1)",
]) {
  test(`after sign-in, next=${evil} stays on this site`, async ({ page }) => {
    await freshAddress(page);
    await signInAs(page, /Sign in as Dana/, evil);
    await expect(page).toHaveURL("http://localhost:3200/dashboard/juniper-row");
  });
}

test("a same-site next path is kept", async ({ page }) => {
  await freshAddress(page);
  await signInAs(page, /Sign in as Dana/, "/b/juniper-row");
  await expect(page).toHaveURL("http://localhost:3200/b/juniper-row");
});

test("sent to sign in from the salon, the clinic's owner still lands on the clinic", async ({
  page,
}) => {
  await freshAddress(page);
  await signInAs(page, /Sign in as Hannah/, "/dashboard/juniper-row/calendar");
  await expect(page).toHaveURL(/\/dashboard\/stonecrop$/);
});

test("too many demo sign-ins from one address show a clear message", async ({ page }) => {
  const ip = await freshAddress(page);
  for (let i = 0; i < 10; i += 1) {
    const r = await page.request.post("/api/auth/sign-in/demo", {
      data: { account: "dana" },
      headers: { origin: "http://localhost:3200", "x-forwarded-for": ip },
    });
    expect(r.status()).toBe(200);
  }
  await page.context().clearCookies();
  await page.goto("/signin");
  await page.getByRole("button", { name: /Sign in as Dana/ }).click();
  await expect(page.getByText(/Too many sign-in attempts from here/)).toBeVisible();
  await expect(page).toHaveURL(/\/signin$/);
});

test("a sign-in POST from another site is refused", async ({ page }) => {
  const ip = await freshAddress(page);
  const r = await page.request.post("/api/auth/sign-in/demo", {
    data: { account: "dana" },
    headers: { origin: "https://evil.example", "x-forwarded-for": ip },
  });
  expect(r.status()).toBe(403);
  expect(r.headers()["set-cookie"] ?? "").not.toMatch(/session_token=/);
});

test("endpoints we don't use are 404", async ({ page }) => {
  for (const [method, path] of [
    ["POST", "/api/auth/sign-up/email"],
    ["POST", "/api/auth/sign-in/email"],
    ["GET", "/api/auth/ok"],
    ["GET", "/api/auth/list-sessions"],
    ["POST", "/api/auth/update-user"],
  ] as const) {
    const r = await page.request.fetch(path, {
      method,
      data: method === "POST" ? {} : undefined,
      headers: { origin: "http://localhost:3200" },
    });
    expect(r.status(), `${method} ${path}`).toBe(404);
  }
  // Magic links are off here (no RESEND_API_KEY), so those are 404 and the form is absent.
  const r = await page.request.post("/api/auth/sign-in/magic-link", {
    data: { email: "a@example.com" },
    headers: { origin: "http://localhost:3200" },
  });
  expect(r.status()).toBe(404);
  await page.goto("/signin");
  await expect(page.getByLabel("Email")).toHaveCount(0);
});

test("nothing left this machine during sign-in, the dashboard and sign-out", () => {
  const log = process.env.SLATEHOUR_NETWORK_LOG!;
  const entries = readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { kind: string; argv: string; via?: string; target?: string });
  // The recorder was really loaded in the app server…
  expect(entries.some((e) => e.kind === "armed" && /next/.test(e.argv))).toBe(true);
  // …and refused nothing.
  expect(entries.filter((e) => e.kind !== "armed")).toEqual([]);
});
