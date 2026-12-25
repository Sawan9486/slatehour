// Takes the home page's pictures from the running app, so they are the product and not drawings
// of it: src/app/_home/*.webp, and marks.json with where the numbered notes point.
//
// Needs the test database seeded for 2026-05-12 and the app on port 3200 with its clock at
// 2026-05-14T16:05:00Z (scripts/fixed-clock.cjs). Run again after a change to these screens:
//   node scripts/home-screens.mjs
import { createRequire } from "node:module";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ORIGIN = "http://localhost:3200";
const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "src/app/_home");
mkdirSync(out, { recursive: true });
// sharp comes with Next; it isn't a dependency of ours, so it is found next to Next.
const sharp = createRequire(realpathSync(path.join(root, "node_modules/next/package.json")))(
  "sharp",
);
const save = async (name, png, quality = 82) => {
  const info = await sharp(png)
    .webp({ quality })
    .toFile(path.join(out, `${name}.webp`));
  console.log(`${name}.webp ${info.width}x${info.height} ${Math.round(info.size / 1024)} KB`);
};

const browser = await chromium.launch();
async function open(width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    timezoneId: "America/Chicago",
  });
  const page = await context.newPage();
  const last = 1 + Math.floor(Math.random() * 250);
  await page.route(`${ORIGIN}/**`, (r) =>
    r.continue({ headers: { ...r.request().headers(), "x-forwarded-for": `198.51.100.${last}` } }),
  );
  return page;
}
const settle = async (page) => {
  await page.waitForLoadState("networkidle");
  await page.mouse.move(1, 1);
  await page.waitForTimeout(400);
};

// 1. A client on a phone, a time chosen.
{
  const page = await open(390, 720);
  await page.goto(`${ORIGIN}/b/juniper-row`);
  await page
    .getByRole("link", { name: /Women's cut and style/ })
    .first()
    .click();
  await page.waitForURL(/\/book\//);
  await settle(page);
  await page.locator('[aria-labelledby^="slots-"] [role="radio"]').nth(1).click();
  await page.waitForTimeout(300);
  // From "Who would you like to see?" down, so the days and the times are both in view.
  await page
    .getByText("Who would you like to see?")
    .evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 20));
  await page.waitForTimeout(200);
  await save("picker", await page.screenshot());
  await page.context().close();
}

// 2. The owner's day, and where the notes point (percent of the picture).
const marks = {};
async function calendar(name, width, height, viewHeight) {
  const page = await open(width, viewHeight);
  await page.goto(`${ORIGIN}/signin?next=/dashboard/juniper-row/calendar`);
  await page.getByRole("button", { name: /Sign in as Dana/ }).click();
  await page.waitForURL(/calendar/);
  await settle(page);
  const region = page.getByRole("region", { name: /by staff member/ });
  await region.evaluate((el) => (el.scrollTop = 0));
  await page.waitForTimeout(200);
  const box = await region.boundingBox();
  const clip = { x: box.x, y: box.y, width: box.width, height: Math.min(height, box.height) };
  marks[name] = await region.evaluate((el, c) => {
    const inside = (r) =>
      r.left > c.x + 60 && r.right < c.x + c.width && r.top > c.y + 60 && r.bottom < c.y + c.height;
    const at = (r) => ({
      x: Math.round(((r.left + r.width / 2 - c.x) / c.width) * 1000) / 10,
      y: Math.round(((r.top + r.height / 2 - c.y) / c.height) * 1000) / 10,
    });
    const boxes = (sel) =>
      [...el.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter(inside);
    const buffer = boxes('[title="Buffer"]').sort((p, q) => q.height - p.height)[0];
    const pause = [...el.querySelectorAll("div")]
      .filter((e) => e.classList.contains("hatch"))
      .map((e) => e.getBoundingClientRect())
      .filter(inside)
      .at(-1);
    const now = [...el.querySelectorAll("div")]
      .filter((e) => e.className.includes?.("border-mark"))
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.left > c.x)[0];
    // The now line runs across: point near the end of its first column.
    const tip = { left: now.left + now.width * 0.85, width: 0, top: now.top, height: now.height };
    return { buffer: at(buffer), pause: at(pause), now: at(tip) };
  }, clip);
  await save(name, await page.screenshot({ clip }));
  await page.context().close();
}
await calendar("day", 1440, 560, 900);
await calendar("day-phone", 390, 520, 1000);

// 3. What the client gets.
{
  const page = await open(390, 1100);
  await page.goto(`${ORIGIN}/b/juniper-row`);
  await page
    .getByRole("link", { name: /Men's cut/ })
    .first()
    .click();
  await page.waitForURL(/\/book\//);
  await settle(page);
  await page.locator('[aria-labelledby^="slots-"] [role="radio"]').first().click();
  await page.getByRole("link", { name: "Continue" }).first().click();
  await page.getByLabel("First name").fill("Lena");
  await page.getByLabel("Last name").fill("Ortiz");
  await page.getByLabel("Email").fill("lena.ortiz4@example.com");
  await page.getByRole("button", { name: "Book appointment" }).click();
  await page.waitForURL(/confirmed/);
  await settle(page);
  await save("confirmation", await page.getByRole("article").screenshot());
}
writeFileSync(path.join(out, "marks.json"), `${JSON.stringify(marks, null, 2)}\n`);
await browser.close();
