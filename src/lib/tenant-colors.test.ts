import { readFileSync } from "node:fs";
import path from "node:path";
import { contrastRatio } from "./contrast";
import {
  channelDistance,
  DEEP_ACCENT_PERCENT,
  deriveTenantColors,
  mixSrgb,
  safeAccentHex,
  WASH_ACCENT_PERCENT,
} from "./tenant-colors";
import { parseColorTokens } from "./tokens";

const css = readFileSync(path.resolve(import.meta.dirname, "../styles/tokens.css"), "utf8");
const base = parseColorTokens(css);
const sets = {
  "Juniper Row": parseColorTokens(css, ".tenant-juniper-row"),
  Stonecrop: parseColorTokens(css, ".tenant-stonecrop"),
};

describe("derived tenant colors", () => {
  it("tokens.css uses the same percentages as the mirror", () => {
    const rule = /\.tenant-derived\s*{([^}]*)}/.exec(css)?.[1] ?? "";
    expect(rule).toContain(
      `--tenant-accent-deep: color-mix(in srgb, var(--tenant-accent) ${DEEP_ACCENT_PERCENT}%, black);`,
    );
    expect(rule).toContain(
      `--tenant-wash: color-mix(in srgb, var(--tenant-accent) ${WASH_ACCENT_PERCENT}%, white);`,
    );
  });

  it.each(Object.entries(sets))("%s: derived values are close to the hand-picked ones", (_n, t) => {
    const d = deriveTenantColors(t["tenant-accent"]!);
    expect(channelDistance(d.deep, t["tenant-accent-deep"]!)).toBeLessThanOrEqual(1);
    expect(channelDistance(d.wash, t["tenant-wash"]!)).toBeLessThanOrEqual(6);
  });

  it.each(Object.entries(sets))("%s: derived values pass the same contrast checks", (_n, t) => {
    const accent = t["tenant-accent"]!;
    const d = deriveTenantColors(accent);
    const pairs: [string, string, string][] = [
      ["on-dark on accent", base["on-dark"]!, accent],
      ["on-dark on deep", base["on-dark"]!, d.deep],
      ["deep on paper (hover link)", d.deep, base.paper!],
      ["accent on wash", accent, d.wash],
      ["ink on wash", base.ink!, d.wash],
    ];
    for (const [label, fg, bg] of pairs) {
      expect(contrastRatio(fg, bg), label).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("mixes like color-mix in sRGB", () => {
    expect(mixSrgb("#ff0000", "#0000ff", 50)).toBe("#800080");
    expect(mixSrgb("#b43b28", "#000000", 100)).toBe("#b43b28");
  });
});

describe("safeAccentHex", () => {
  it("accepts # and six hex digits only", () => {
    expect(safeAccentHex("#B43B28")).toBe("#b43b28");
    for (const bad of [
      "b43b28",
      "#fff",
      "#b43b28z",
      "red",
      "#000;background:url(x)",
      "",
      null,
      7,
    ]) {
      expect(safeAccentHex(bad)).toBeNull();
    }
  });
});
