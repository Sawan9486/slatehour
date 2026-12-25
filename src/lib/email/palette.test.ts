// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseColorTokens } from "@/lib/tokens";
import { EMAIL_PALETTE } from "./palette.generated";

it("matches tokens.css (run node scripts/gen-email-palette.mjs after changing it)", () => {
  const css = readFileSync(path.join(process.cwd(), "src/styles/tokens.css"), "utf8");
  const tokens = parseColorTokens(css);
  for (const [name, value] of Object.entries(EMAIL_PALETTE)) {
    expect([name, tokens[name]?.toLowerCase()]).toEqual([name, value]);
  }
});
