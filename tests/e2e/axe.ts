import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/** axe with the WCAG 2.x A/AA and best-practice rules: serious and critical issues only. */
export async function seriousViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.impact}: ${v.id} ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}
