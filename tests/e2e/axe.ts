import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/**
 * Waits until every animation and transition that has an end is over. A dialog fades in for 200ms;
 * on a slow machine axe would measure its half-transparent colours, not the ones people read.
 */
async function settled(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const ending = document
      .getAnimations()
      .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime));
    // One that is cancelled (its element went away) rejects: it is over too.
    await Promise.allSettled(ending.map((a) => a.finished));
  });
}

/**
 * axe with the WCAG 2.x A/AA and best-practice rules, on the page at rest: serious and critical
 * issues only.
 */
export async function seriousViolations(page: Page): Promise<string[]> {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.impact}: ${v.id} ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}
