// Nothing moves by itself once a page is on screen: a late part would push the next tap onto the
// wrong thing. Measured by the browser (layout shift), with scripts that come late, for a visitor
// in the salon's time zone and one far from it.
import { expect, test, type Browser } from "@playwright/test";

const PAGES = ["/", "/b/juniper-row", "/b/stonecrop", "/b/juniper-row/find", "/signin"];

/** Everything that moved, with the parts that did. `picker` opens the first service's times. */
async function shifts(
  browser: Browser,
  options: { path: string; picker?: boolean; width: number; timezoneId: string; taken?: boolean },
) {
  const { width, timezoneId } = options;
  const context = await browser.newContext({ viewport: { width, height: 812 }, timezoneId });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const w = window as unknown as { __shifts: string[] };
    w.__shifts = [];
    type Shift = PerformanceEntry & {
      value: number;
      sources: { node: Node | null; previousRect: DOMRect; currentRect: DOMRect }[];
    };
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as Shift[]) {
        const parts = e.sources.map((s) => {
          const text = (s.node?.textContent ?? "?").trim().slice(0, 30);
          return `${text}: ${s.previousRect.y}>${s.currentRect.y}`;
        });
        w.__shifts.push(`${e.value.toFixed(4)} ${parts.join(" | ")}`);
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  let path = options.path;
  if (options.picker) {
    await page.goto(path);
    path = (await page.getByRole("link", { name: /Men's cut/ }).getAttribute("href"))!;
  }
  if (options.taken) {
    // As if this tab had just been told that the second time went.
    await page.goto(path);
    const start = await page.evaluate(
      () => document.documentElement.innerHTML.match(/start\\*":\\*"([^"\\]+)/g)![1]!,
    );
    await page.evaluate(
      ([slug, serviceId, at]) =>
        sessionStorage.setItem(
          "slatehour:taken",
          JSON.stringify([{ slug, serviceId, staffId: "any", start: at, at: Date.now() }]),
        ),
      ["juniper-row", path.split("/").pop()!, start.match(/\d{4}-[^"\\]+/)![0]] as const,
    );
  }
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue().catch(() => {});
  });
  await page.goto(path, { waitUntil: "networkidle" });
  const struck = await page.locator('[aria-labelledby^="slots-"] .line-through').count();
  const zoneButton = await page.getByRole("button", { name: /^Show in / }).count();
  const moved = await page.evaluate(() => (window as unknown as { __shifts: string[] }).__shifts);
  await context.close();
  return { moved, struck, zoneButton };
}

for (const width of [375, 1280]) {
  for (const timezoneId of ["Asia/Kolkata", "America/Chicago"]) {
    test(`nothing moves on the time picker at ${width}px, ${timezoneId}`, async ({ browser }) => {
      const at = { path: "/b/juniper-row", picker: true, width, timezoneId };
      const plain = await shifts(browser, at);
      expect(plain.moved).toEqual([]);
      expect(plain.zoneButton).toBe(timezoneId === "Asia/Kolkata" ? 1 : 0);
      const taken = await shifts(browser, { ...at, taken: true });
      expect(taken.struck).toBe(1);
      expect(taken.moved).toEqual([]);
    });
  }
  test(`nothing moves on the other public pages at ${width}px`, async ({ browser }) => {
    for (const path of PAGES) {
      const { moved } = await shifts(browser, { path, width, timezoneId: "Asia/Kolkata" });
      expect(moved, path).toEqual([]);
    }
  });
}
