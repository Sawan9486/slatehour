import { readFileSync } from "node:fs";
import path from "node:path";
import { contrastRatio, formatRatio, luminance } from "./contrast";
import { parseColorTokens } from "./tokens";

const css = readFileSync(path.resolve(import.meta.dirname, "../styles/tokens.css"), "utf8");
const t = parseColorTokens(css);
const juniper = parseColorTokens(css, ".tenant-juniper-row");
const stonecrop = parseColorTokens(css, ".tenant-stonecrop");

describe("contrast maths", () => {
  it("matches the WCAG reference values", () => {
    expect(luminance("#ffffff")).toBeCloseTo(1, 5);
    expect(luminance("#000000")).toBe(0);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  it("rounds down for display", () => {
    expect(formatRatio(4.499)).toBe("4.49");
  });

  it("rejects shorthand hex", () => {
    expect(() => luminance("#fff")).toThrow();
  });
});

describe("token parsing", () => {
  it("finds the base and tenant tokens", () => {
    expect(t.paper).toBe("#f4f7fb");
    expect(Object.keys(t)).toHaveLength(38);
    expect(juniper["tenant-accent"]).toBe("#b43b28");
    expect(stonecrop["tenant-accent"]).toBe("#0f6e6a");
  });
});

type Pair = [fg: string, bg: string, min: number];

function check(pairs: Pair[], fgMap = t, bgMap = t) {
  for (const [fg, bg, min] of pairs) {
    const a = fgMap[fg] ?? t[fg];
    const b = bgMap[bg] ?? t[bg];
    expect(a, fg).toBeDefined();
    expect(b, bg).toBeDefined();
    expect(contrastRatio(a!, b!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
  }
}

describe("token contrast (WCAG AA)", () => {
  it("body and secondary text reach 4.5:1 on every paper", () => {
    const surfaces = ["paper", "paper-raised", "paper-sunk", "primary-wash"];
    check(surfaces.flatMap((s) => [["ink", s, 4.5] as Pair, ["ink-muted", s, 4.5] as Pair]));
  });

  it("primary, link and accent colors reach 4.5:1 as text on paper", () => {
    check([
      ["primary", "paper", 4.5],
      ["primary", "paper-raised", 4.5],
      ["mark", "paper", 4.5],
      ["error", "paper", 4.5],
      ["error", "paper-raised", 4.5],
      ["warning", "paper", 4.5],
    ]);
  });

  it("input borders reach 3:1 against the surfaces inputs sit on", () => {
    check([
      ["border-input", "paper-raised", 3],
      ["border-input", "paper", 3],
    ]);
  });

  it("badge text reaches 4.5:1 on its wash", () => {
    check([
      ["success", "success-wash", 4.5],
      ["warning", "warning-wash", 4.5],
      ["error", "error-wash", 4.5],
      ["info", "info-wash", 4.5],
      ["info", "primary-wash", 4.5],
      ["ink-muted", "paper-sunk", 4.5],
      ["primary", "primary-wash", 4.5],
    ]);
  });

  it("on-dark text reaches 4.5:1 on primary, mark and error fills", () => {
    check([
      ["on-dark", "primary", 4.5],
      ["on-dark", "primary-deep", 4.5],
      ["on-dark", "mark", 4.5],
      ["on-dark", "error", 4.5],
    ]);
  });

  it.each([
    ["Juniper Row", juniper],
    ["Stonecrop", stonecrop],
  ])("%s: on-accent text, accent text and wash text reach 4.5:1", (_name, tenant) => {
    check(
      [
        ["on-dark", "tenant-accent", 4.5],
        ["on-dark", "tenant-accent-deep", 4.5],
        ["tenant-accent", "paper", 4.5],
        ["tenant-accent", "paper-raised", 4.5],
        ["tenant-accent", "tenant-wash", 4.5],
        ["ink", "tenant-wash", 4.5],
      ],
      tenant,
      tenant,
    );
  });

  it("the dark side menu: text reaches 4.5:1, the edge and focus ring 3:1", () => {
    check([
      ["rail-ink", "rail", 4.5],
      ["rail-ink", "rail-current", 4.5],
      ["rail-ink-current", "rail", 4.5],
      ["rail-ink-current", "rail-current", 4.5],
      ["rail-error", "rail", 4.5],
      ["rail-mark", "rail", 3],
      ["rail-mark", "rail-current", 3],
    ]);
  });

  it.each([1, 2, 3, 4, 5])("staff %i: text reads on the wash, the edge reaches 3:1", (n) => {
    const wash = `staff-${n}-wash`;
    check([
      ["ink", wash, 4.5],
      ["ink-muted", wash, 4.5],
      [`staff-${n}`, wash, 3],
      // The edge and the swatch also sit on the calendar's own surfaces.
      [`staff-${n}`, "paper", 3],
      [`staff-${n}`, "paper-raised", 3],
      [`staff-${n}`, "paper-sunk", 3],
    ]);
  });

  it("status tags on a booking, and chart bars, reach their minimums", () => {
    check([
      ["warning", "paper-raised", 4.5],
      ["error", "paper-raised", 4.5],
      ["ink-muted", "paper-raised", 4.5],
      ["chart", "paper", 3],
      ["primary", "paper", 3],
    ]);
  });

  it("--rule is decorative: below 3:1, so it must never be the only boundary of a control", () => {
    expect(contrastRatio(t.rule!, t.paper!)).toBeLessThan(3);
  });
});
