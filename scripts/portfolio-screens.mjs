// Takes the ten portfolio screenshots in order, and pairs the phone
// ones on a wide canvas. It books a men's cut at Juniper Row on the way, so aim it at a demo.
//   node scripts/portfolio-screens.mjs <folder>                              the app on port 3200
//   APP_URL=https://… node scripts/portfolio-screens.mjs <folder>            the live demo
// For the day calendar, run it when it is about 11:00 to 16:00 on a working day in Austin.
import { createRequire } from "node:module";
import { mkdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ORIGIN = (process.env.APP_URL ?? "http://localhost:3200").replace(/\/$/, "");
const out = process.argv[2];
if (!out) {
  console.error("Usage: node scripts/portfolio-screens.mjs <folder>");
  process.exit(2);
}
mkdirSync(out, { recursive: true });
const root = path.resolve(import.meta.dirname, "..");
// sharp comes with Next; it isn't a dependency of ours, so it is found next to Next.
const sharp = createRequire(realpathSync(path.join(root, "node_modules/next/package.json")))(
  "sharp",
);

const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
const phone = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  hasTouch: true,
  isMobile: true,
};
const open = async (device) =>
  (await browser.newContext({ ...device, timezoneId: "America/Chicago" })).newPage();
const settle = async (page) => {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
};
const go = async (page, to) => {
  await page.goto(ORIGIN + to);
  await settle(page);
};
async function shot(page, name) {
  await settle(page);
  const file = path.join(out, `${name}.png`);
  await page.screenshot({ path: file });
  const { width, height } = await sharp(file).metadata();
  console.log(`${name}.png ${width}x${height}`);
}

// The owner's screens.
const owner = await open(desktop);
await go(owner, "/signin?next=/dashboard/juniper-row/calendar");
await owner.getByRole("button", { name: /Sign in as Dana/ }).click();
await owner.waitForURL(/dashboard/);
await settle(owner);
const balayage = owner.getByRole("button", { name: /Balayage/ }).first();
if (await balayage.count()) await balayage.click();
else console.warn("01: no balayage on this day; open another day by hand for the cover.");
await shot(owner, "01-day-calendar");
await go(owner, "/dashboard/juniper-row/stats");
await shot(owner, "07-stats");
await go(owner, "/dashboard/juniper-row/billing");
await shot(owner, "08-billing");

// The booking pages.
const visitor = await open(desktop);
await go(visitor, "/b/juniper-row");
await shot(visitor, "02-juniper-home");
await go(visitor, "/b/stonecrop");
await shot(visitor, "04-stonecrop-home");
await go(visitor, "/styleguide");
await shot(visitor, "10-styleguide");

// A client on a phone. The first free time is less than 24 hours away on a working day, so the
// manage page shows the salon's policy.
const client = await open(phone);
{
  const page = client;
  await go(page, "/b/juniper-row");
  await page
    .getByRole("link", { name: /Men's cut/ })
    .first()
    .click();
  await page.waitForURL(/\/book\//);
  await settle(page);
  const times = page.locator('[aria-labelledby^="slots-"] [role="radio"]');
  await times.first().click();
  await shot(page, "03-time-picker-mobile");
  await page.getByRole("link", { name: "Continue" }).first().click();
  await page.getByLabel("First name").fill("Lena");
  await page.getByLabel("Last name").fill("Ortiz");
  await page.getByLabel("Email").fill("lena.ortiz4@example.com");
  await page.getByRole("button", { name: "Book appointment" }).click();
  await page.waitForURL(/confirmed/);
  await settle(page);
}
await client.evaluate(() => window.scrollTo(0, 0));
await shot(client, "05-confirmation-mobile");
await client.getByRole("link", { name: "Manage booking" }).click();
await client.waitForURL(/\/m\//);
await settle(client);
// Down to the salon's policy and the two actions.
await client
  .getByRole("heading", { name: "Change or cancel" })
  .evaluate((h) => h.parentElement.scrollIntoView({ block: "end" }));
await shot(client, "06-manage-mobile");

// Its email, as the owner sees it in the outbox.
await go(owner, "/dashboard/juniper-row/outbox");
await owner
  .getByRole("navigation", { name: "Outbox" })
  .getByRole("link", { name: /^(?!.*New booking).*Lena Ortiz/s })
  .first()
  .click();
await settle(owner);
// The email's foot with its calendar file and what's inside it.
await owner
  .getByRole("table", { name: "What's inside" })
  .evaluate((t) => t.scrollIntoView({ block: "end" }));
await shot(owner, "09-outbox");
await browser.close();

// Phone shots in pairs on a cool white canvas, so a landscape frame doesn't crop them.
async function pair(name, left, right) {
  const height = 1340;
  const images = await Promise.all(
    [left, right].map((f) =>
      sharp(path.join(out, `${f}.png`))
        .resize({ height })
        .toBuffer(),
    ),
  );
  const { width } = await sharp(images[0]).metadata();
  const gap = 160;
  const x = Math.round((2000 - 2 * width - gap) / 2);
  await sharp({ create: { width: 2000, height: 1500, channels: 3, background: "#F4F7FB" } })
    .composite([
      { input: images[0], left: x, top: 80 },
      { input: images[1], left: x + width + gap, top: 80 },
    ])
    .png()
    .toFile(path.join(out, `${name}.png`));
  console.log(`${name}.png 2000x1500`);
}
await pair("03+05-mobile-pair", "03-time-picker-mobile", "05-confirmation-mobile");
await pair("05+06-mobile-pair", "05-confirmation-mobile", "06-manage-mobile");
