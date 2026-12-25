import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { hydrated } from "./hydration";

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) =>
        `${v.impact}: ${v.id} (${v.nodes.length}) ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(" "))
          .join(" | ")}`,
    );
}

test.describe("/styleguide", () => {
  test("is noindex", async ({ page }) => {
    await page.goto("/styleguide");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });

  test("axe: no serious or critical issues", async ({ page }) => {
    await page.goto("/styleguide");
    expect(await seriousViolations(page)).toEqual([]);
  });

  test("axe: no serious or critical issues with the dialog open", async ({ page }) => {
    await page.goto("/styleguide");
    await (await hydrated(page.getByRole("button", { name: "Open the cancel dialog" }))).click();
    await expect(page.getByRole("dialog", { name: "Cancel this appointment?" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test("axe: no serious or critical issues with the side panel open", async ({ page }) => {
    await page.goto("/styleguide");
    await (await hydrated(page.getByRole("button", { name: "Open the side panel" }))).click();
    await expect(page.getByRole("dialog", { name: "Marcus Bell, 11:15 AM" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });

  for (const width of [375, 768, 1280, 1440]) {
    test(`no sideways page scroll at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/styleguide");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test("wide tables scroll inside a keyboard-focusable box", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await page.goto("/styleguide");
    const region = page.getByRole("region", { name: "Bookings, sample" });
    await expect(region).toHaveAttribute("tabindex", "0");
    const scrolls = await region.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(scrolls).toBe(true);
  });

  test("Public Sans digits are equal width with tabular figures", async ({ page }) => {
    await page.goto("/styleguide");
    await page.evaluate(() => document.fonts.ready);
    const widths = await page.evaluate(() => {
      const measure = (text: string, numeric: string) => {
        const span = document.createElement("span");
        span.textContent = text;
        span.style.fontFamily = getComputedStyle(document.body).fontFamily;
        span.style.fontSize = "40px";
        span.style.fontVariantNumeric = numeric;
        span.style.position = "absolute";
        document.body.append(span);
        const w = span.getBoundingClientRect().width;
        span.remove();
        return w;
      };
      return {
        family: getComputedStyle(document.body).fontFamily,
        loaded:
          document.fonts.check('40px "Public Sans"') ||
          [...document.fonts].some(
            (f) => f.family.includes("Public Sans") && f.status === "loaded",
          ),
        tabular: ["1111111111", "8888888888", "0000000000"].map((t) => measure(t, "tabular-nums")),
        proportional: ["1111111111", "8888888888"].map((t) => measure(t, "proportional-nums")),
      };
    });
    console.log("tnum measurement", JSON.stringify(widths));
    expect(widths.loaded).toBe(true);
    const [one, eight, zero] = widths.tabular;
    expect(Math.abs(one! - eight!)).toBeLessThan(0.5);
    expect(Math.abs(one! - zero!)).toBeLessThan(0.5);
  });

  test("date strip and slot grid move with arrow keys", async ({ page }) => {
    await page.goto("/styleguide");
    const morning = page.locator("#sg-juniper-row-morning + [role=radiogroup]");
    // Click (as a person would) rather than focus(): a programmatic focus before hydration
    // leaves the selection on the demo's preset time.
    await (await hydrated(morning.getByRole("radio").first())).click();
    await page.keyboard.press("ArrowRight");
    await expect(morning.getByRole("radio", { checked: true })).toHaveAccessibleName(
      /^Thursday, May 14, 10:15 AM Central Time, with Dana$/,
    );

    const strip = page.getByRole("radiogroup", { name: "Choose a day at Juniper Row Salon" });
    await strip.getByRole("radio", { checked: true }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(strip.getByRole("radio", { checked: true })).toHaveAccessibleName(
      "Friday, May 15",
    );
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(strip.getByRole("radio", { checked: true })).toHaveAccessibleName(
      "Wednesday, May 13",
    );
    // Sunday and Monday have no times and are skipped.
    await page.keyboard.press("End");
    await expect(strip.getByRole("radio", { checked: true })).toHaveAccessibleName(
      "Saturday, May 23",
    );
    await expect(
      page.getByText("This sample only has times for Thursday, May 14.").first(),
    ).toBeVisible();
  });

  for (const width of [375, 1280]) {
    test(`the sample email shows in its frame at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/styleguide");
      const frameEl = page.locator('iframe[title^="Email"]').first();
      await frameEl.scrollIntoViewIfNeeded();
      const box = (await frameEl.boundingBox())!;
      expect(box.width).toBeGreaterThan(width === 375 ? 280 : 400);
      const frame = page.frameLocator('iframe[title^="Email"]').first();
      await expect(frame.getByText("Juniper Row Salon").first()).toBeVisible();
      await expect(frame.getByText("Thursday, May 14").first()).toBeVisible();
    });
  }

  for (const motion of ["no-preference", "reduce"] as const) {
    test(`a toast fades out before it is removed (${motion} motion)`, async ({ page }) => {
      test.setTimeout(30_000);
      await page.emulateMedia({ reducedMotion: motion });
      await page.goto("/styleguide");
      // Log animation events on toasts and the moment a toast's <li> leaves the DOM.
      await page.evaluate(() => {
        const log: string[] = [];
        (window as unknown as { toastLog: string[] }).toastLog = log;
        const isToast = (n: EventTarget | Node | null) =>
          n instanceof HTMLElement &&
          n.tagName === "LI" &&
          n.closest('[role="region"][aria-label^="Notification"]') !== null;
        for (const type of ["animationstart", "animationend"]) {
          document.addEventListener(
            type,
            (e) => {
              const ev = e as AnimationEvent;
              if (isToast(ev.target)) log.push(`${type}:${ev.animationName}`);
            },
            true,
          );
        }
        new MutationObserver((records) => {
          for (const r of records) {
            // A removed node is already detached, so check the parent it was removed from.
            const fromList =
              r.target instanceof HTMLElement &&
              r.target.tagName === "OL" &&
              r.target.closest('[role="region"][aria-label^="Notification"]') !== null;
            for (const n of r.removedNodes) {
              if (fromList && n instanceof HTMLElement && n.tagName === "LI") log.push("removed");
            }
          }
        }).observe(document.body, { childList: true, subtree: true });
      });

      await (await hydrated(page.getByRole("button", { name: "Show success toast" }))).click();
      const toasts = page.getByRole("region", { name: /^Notification/ }).locator("li");
      const toast = toasts.filter({ hasText: "Booking marked completed." });
      await expect(toast).toBeVisible();
      // Move the pointer away so the 5-second timer isn't paused by hover.
      await page.mouse.move(0, 0);
      await expect(toast).toHaveCount(0, { timeout: 10_000 });

      const log = await page.evaluate(() => (window as unknown as { toastLog: string[] }).toastLog);
      const fadeOutEnd = log.indexOf("animationend:fade-out");
      const removed = log.indexOf("removed");
      expect(log, log.join(", ")).toContain("animationstart:fade-out");
      expect(fadeOutEnd, log.join(", ")).toBeGreaterThanOrEqual(0);
      expect(removed, log.join(", ")).toBeGreaterThan(fadeOutEnd);
      // Nothing left in the live toast list (section 8's static preview card isn't in it).
      await expect(toasts).toHaveCount(0);
    });
  }

  test.describe("tap targets at 375px", () => {
    test.use({ viewport: { width: 375, height: 800 } });

    test("every button, link-as-button, radio, switch and choice row is at least 44 x 44", async ({
      page,
    }) => {
      await page.goto("/styleguide");
      const small = await page.evaluate(() => {
        const MIN = 44;
        const out: string[] = [];
        const visible = (el: Element) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.visibility !== "hidden";
        };
        const describe = (el: Element) =>
          `${el.tagName.toLowerCase()}${el.getAttribute("role") ? `[role=${el.getAttribute("role")}]` : ""} "${(el.textContent ?? el.getAttribute("aria-label") ?? "").trim().slice(0, 40)}"`;
        const check = (el: Element, box: Element = el) => {
          if (!visible(el) && !visible(box)) return;
          const r = box.getBoundingClientRect();
          if (r.width < MIN || r.height < MIN) {
            out.push(`${describe(el)} is ${Math.round(r.width)} x ${Math.round(r.height)}`);
          }
        };
        // Calendar blocks are exempt: their height is their duration.
        const inCalendar = (el: Element) => !!el.closest("[data-start-min]");

        for (const el of document.querySelectorAll('button, [role="button"], [role="radio"]')) {
          // Switches are measured by their row below: the whole row is the target.
          if (inCalendar(el) || el.getAttribute("role") === "switch") continue;
          check(el);
        }
        // Links styled as blocks or buttons; links inside sentences (display: inline) are exempt.
        for (const el of document.querySelectorAll("a[href]")) {
          if (getComputedStyle(el).display === "inline") continue;
          check(el);
        }
        // Checkboxes, radios and switches: the whole row is the target.
        for (const el of document.querySelectorAll(
          'input[type="checkbox"], input[type="radio"], [role="switch"]',
        )) {
          const row = el.closest("[data-tap-row]");
          if (!row) {
            out.push(`${describe(el)} has no tap row`);
            continue;
          }
          check(el, row);
        }
        return out;
      });
      expect(small).toEqual([]);
    });

    test("tapping the far end of a choice row toggles it", async ({ page }) => {
      await page.goto("/styleguide");
      const rows = page.locator("[data-tap-row]");
      const count = await rows.count();
      let tried = 0;
      for (let i = 0; i < count; i++) {
        const row = rows.nth(i);
        const control = row.locator('input, [role="switch"]').first();
        if (!(await row.isVisible()) || (await control.isDisabled())) continue;
        const read = () =>
          control.evaluate((el) =>
            el instanceof HTMLInputElement
              ? el.checked
              : el.getAttribute("aria-checked") === "true",
          );
        const before = await read();
        const isRadio = (await control.getAttribute("type")) === "radio";
        if (isRadio && before) continue; // a checked radio can't be unchecked by a tap
        await row.scrollIntoViewIfNeeded();
        const box = (await row.boundingBox())!;
        // Far right, vertically centred: away from the box and the label text.
        await page.mouse.click(box.x + box.width - 4, box.y + box.height / 2);
        expect(await read(), `row ${i}`).toBe(!before);
        tried++;
      }
      expect(tried).toBeGreaterThan(5);
    });
  });
});

test("opens at its top: no example takes the focus", async ({ page }) => {
  await page.goto("/styleguide");
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => [window.scrollY, document.activeElement?.tagName])).toEqual([
    0,
    "BODY",
  ]);
});
