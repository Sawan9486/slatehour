// The security pass: who can open what, on every route in
// tests/e2e/routes.ts; the headers; a Content-Security-Policy that nothing in the app breaks; and
// error answers that say nothing about the inside.
import { expect, test, type Page } from "@playwright/test";
import { and, eq, isNotNull } from "drizzle-orm";
import { createDatabase } from "../../src/lib/db/client";
import { bookings, clients, emailLog, services, staff } from "../../src/lib/db/schema";
import { stableUuid } from "../../src/lib/seed/random";
import { testDatabaseUrls } from "../test-database";
import { ENTRY_PAGES, OWNER_PAGES, PUBLIC_PAGES, STAFF_PAGES } from "./routes";

const JUNIPER = stableUuid("juniper-row/tenant");
const MARISOL = stableUuid("juniper-row/staff/marisol");
/** A real ID of Juniper Row for each page that takes one: not Marisol's. */
const ids: Record<string, string> = {};
let emailWithFile = "";

test.beforeAll(async () => {
  const db = createDatabase(testDatabaseUrls().adminUrl, { max: 1 });
  await db.withTenant(JUNIPER, async (tx) => {
    const dana = stableUuid("juniper-row/staff/dana");
    const [b] = await tx.select().from(bookings).where(eq(bookings.staffId, dana)).limit(1);
    const [s] = await tx.select({ id: services.id }).from(services).limit(1);
    const mine = new Set(
      (await tx.select().from(bookings).where(eq(bookings.staffId, MARISOL))).map(
        (x) => x.clientId,
      ),
    );
    const all = await tx.select({ id: clients.id }).from(clients);
    const [e] = await tx
      .select({ id: emailLog.id })
      .from(emailLog)
      .innerJoin(bookings, eq(bookings.id, emailLog.bookingId))
      .where(and(isNotNull(emailLog.ics), eq(bookings.staffId, dana)))
      .limit(1);
    ids["/dashboard/[slug]/bookings/[id]"] = b!.id;
    ids["/dashboard/[slug]/clients/[id]"] = all.find((c) => !mine.has(c.id))!.id;
    ids["/dashboard/[slug]/services/[id]"] = s!.id;
    ids["/dashboard/[slug]/staff/[id]"] = dana;
    emailWithFile = e!.id;
    expect((await tx.select().from(staff)).length).toBe(5);
  });
  await db.end();
});

let ipCounter = 30;
async function signIn(page: Page, who: RegExp, slug = "juniper-row") {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `192.0.2.${ipCounter++}` });
  await page.goto(`/signin?next=/dashboard/${slug}`);
  await page.getByRole("button", { name: who }).click();
  await page.waitForURL((url) => url.pathname.startsWith("/dashboard/"));
}
const juniper = (route: string) =>
  route.replace("[slug]", "juniper-row").replace("[id]", ids[route] ?? "");
const status = async (page: Page, path: string) =>
  (await page.request.get(path, { maxRedirects: 0 })).status();

test("signed out, every dashboard page asks to sign in and shows nothing", async ({ page }) => {
  for (const route of [...ENTRY_PAGES, ...STAFF_PAGES, ...OWNER_PAGES]) {
    const res = await page.request.get(juniper(route), { maxRedirects: 0 });
    expect(res.status(), route).toBe(307);
    expect(res.headers().location, route).toMatch(/^\/signin\?next=/);
    expect(await res.text(), route).not.toMatch(/example\.com|Dana|Balayage/);
  }
  expect(await status(page, `/api/outbox/${emailWithFile}/ics`)).toBe(404);
});

test("another business's owner gets a 404 on every page, with real IDs too", async ({ page }) => {
  await signIn(page, /Sign in as Hannah/, "stonecrop");
  for (const route of [...STAFF_PAGES, ...OWNER_PAGES]) {
    expect(await status(page, juniper(route)), route).toBe(404);
    // Juniper Row's IDs under her own address find nothing either.
    if (route.includes("[id]")) {
      const mine = juniper(route).replace("juniper-row", "stonecrop");
      expect(await status(page, mine), mine).toBe(404);
    }
  }
  expect(await status(page, `/api/outbox/${emailWithFile}/ics`)).toBe(404);
});

test("staff open the shared pages, never the owner's or a colleague's", async ({ page }) => {
  await signIn(page, /Sign in as Marisol/);
  for (const route of STAFF_PAGES) {
    expect(await status(page, juniper(route)), route).toBe(route.includes("[id]") ? 404 : 200);
  }
  for (const route of OWNER_PAGES) expect(await status(page, juniper(route)), route).toBe(404);
  expect(await status(page, `/api/outbox/${emailWithFile}/ics`)).toBe(404);
});

test("the owner opens them all", async ({ page }) => {
  await signIn(page, /Sign in as Dana/);
  for (const route of [...STAFF_PAGES, ...OWNER_PAGES]) {
    expect(await status(page, juniper(route)), route).toBe(200);
  }
  expect(await status(page, `/api/outbox/${emailWithFile}/ics`)).toBe(200);
});

test("security headers are on every kind of answer", async ({ request }) => {
  for (const path of ["/", "/b/juniper-row", "/signin", "/no-such-page", "/api/cron/reminders"]) {
    const h = (await request.get(path)).headers();
    expect(h["x-content-type-options"], path).toBe("nosniff");
    expect(h["x-frame-options"], path).toBe("DENY");
    expect(h["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
    expect(h["x-powered-by"], path).toBeUndefined();
    expect(h.server ?? "", path).toBe("");
    if (path.startsWith("/api")) continue;
    expect(h["content-security-policy"], path).toContain("frame-ancestors 'none'");
  }
  const twice = await Promise.all([1, 2].map(() => request.get("/b/juniper-row")));
  const [a, b] = twice.map((r) => r.headers()["content-security-policy"]);
  expect(a).toContain("'nonce-");
  expect(a).not.toBe(b);
  expect(a).not.toMatch(/script-src[^;]*unsafe-inline/);
});

test("nothing in the app breaks the Content-Security-Policy", async ({ page }) => {
  const broken: string[] = [];
  await page.exposeFunction("__csp", (v: string) => broken.push(v));
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) => {
      const w = window as unknown as { __csp: (v: string) => void };
      w.__csp(`${location.pathname}: ${e.effectiveDirective} ${e.blockedURI}`);
    }),
  );
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const haircut = stableUuid("juniper-row/service/mens-cut");
  for (const route of [
    ...PUBLIC_PAGES,
    "/no-such-page",
    "/b/no-such-business",
    "/b/juniper-row/no/such/page",
    "/dashboard/juniper-row/nothing",
  ]) {
    await page.goto(route.replace("[slug]", "juniper-row").replace("[serviceId]", haircut));
    await page.waitForLoadState("networkidle");
  }
  await signIn(page, /Sign in as Dana/);
  for (const route of [...STAFF_PAGES, ...OWNER_PAGES]) {
    await page.goto(juniper(route));
    await page.waitForLoadState("networkidle");
  }
  expect(broken).toEqual([]);
  expect(errors).toEqual([]);
});

test("a script put into a page without the nonce doesn't run", async ({ page }) => {
  await page.goto("/b/juniper-row");
  const ran = await page.evaluate(async () => {
    const w = window as unknown as { __ran?: boolean };
    const s = document.createElement("div");
    s.innerHTML = '<img src="/nope" onerror="window.__ran = true">';
    document.body.append(s);
    const inline = document.createElement("script");
    inline.textContent = "window.__ran = true";
    document.body.append(inline);
    await new Promise((r) => setTimeout(r, 500));
    return w.__ran === true;
  });
  expect(ran).toBe(false);
});

test("bad requests get short, plain answers", async ({ request }) => {
  const inside = /at \/|node_modules|postgres|select |drizzle|Error:|stack|slatehour_app/i;
  const answers = await Promise.all([
    request.get("/api/t/juniper-row/availability?serviceId=1'%20or%201=1"),
    request.get("/api/t/nope/availability"),
    request.get("/api/outbox/not-an-id/ics"),
    request.get("/b/juniper-row/m/%00/emails/x/ics"),
    request.get("/b/juniper-row/book/not-a-uuid"),
    request.get("/b/%2e%2e%2fetc"),
    request.post("/api/razorpay/webhook", { data: "{" }),
    request.post("/api/auth/sign-in/demo", { data: { account: "root" } }),
    request.post("/b/juniper-row/details", { headers: { "next-action": "x" }, data: "{}" }),
  ]);
  for (const res of answers) {
    expect(res.status(), res.url()).toBeGreaterThanOrEqual(400);
    expect(res.status(), res.url()).toBeLessThan(500);
    const type = res.headers()["content-type"] ?? "";
    if (!type.includes("html")) expect(await res.text(), res.url()).not.toMatch(inside);
  }
});

test("the sign-in page never sends anyone to another site", async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `192.0.2.${ipCounter++}` });
  for (const next of [
    "https://evil.example",
    "//evil.example",
    "/%5Cevil.example",
    "javascript:alert(1)",
  ]) {
    await page.context().clearCookies();
    await page.goto(`/signin?next=${encodeURIComponent(next)}`);
    await page.getByRole("button", { name: /Sign in as Dana/ }).click();
    await page.waitForURL((url) => url.pathname.startsWith("/dashboard"));
    expect(new URL(page.url()).host).toBe("localhost:3200");
  }
});
