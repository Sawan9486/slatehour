#!/usr/bin/env node
// Screenshots of /styleguide for review: full page at 375/768/1280/1440 and one image per
// section at 1440 and 375. Needs a running server: APP_URL defaults to http://localhost:3000
// (pnpm dev); pass APP_URL for another port. Output goes to tmp/styleguide/ (git-ignored).
//
// Email previews are sandboxed iframes, which Chromium paints late or not at all when they are
// off-screen. Before every capture the script waits until each email frame has loaded, shows
// text, and has had two animation frames to paint. Full-page images are taken with the viewport
// as tall as the page (section images too), so nothing is off-screen at capture time.
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

const base = process.env.APP_URL ?? "http://localhost:3000";
const out = path.resolve(import.meta.dirname, "../tmp/styleguide");
await mkdir(out, { recursive: true });

const twoFrames = (page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );

/** Waits until every email iframe inside `scope` (a page or locator) has painted its text. */
async function emailFramesPainted(page, scope = page) {
  const frames = scope.locator('iframe[title^="Email"]');
  for (let i = 0; i < (await frames.count()); i++) {
    const handle = await frames.nth(i).elementHandle();
    const frame = await handle.contentFrame();
    await frame.waitForLoadState("load");
    await frame.waitForFunction(() => document.body && document.body.innerText.trim().length > 0);
  }
  await twoFrames(page);
}

const browser = await chromium.launch();
try {
  for (const width of [375, 768, 1280, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(`${base}/styleguide`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);

    // Full page: grow the viewport to the page height so every frame is on-screen.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width, height });
    await emailFramesPainted(page);
    await page.screenshot({ path: path.join(out, `styleguide-${width}.png`) });

    if (width === 1440 || width === 375) {
      const ids = await page.$$eval("main > section", (els) => els.map((e) => e.id));
      for (const [i, id] of ids.entries()) {
        // The viewport is still page-tall, so each section is wholly on-screen.
        const section = page.locator(`#${id}`);
        await emailFramesPainted(page, section);
        await section.screenshot({
          path: path.join(
            out,
            `section-${width === 375 ? "375-" : ""}${String(i + 1).padStart(2, "0")}-${id}.png`,
          ),
        });
      }
    }
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(`Saved to ${path.relative(process.cwd(), out)}/`);
