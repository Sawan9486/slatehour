// A tenant's colors come from one stored value, accent_hex. The wash and the deeper hover shade
// are derived in tokens.css (.tenant-derived) with color-mix in sRGB; this file mirrors that
// formula so tests can check the results against the hand-picked values and for contrast.

import { contrastRatio } from "./contrast";
import { EMAIL_PALETTE } from "./email/palette.generated";

export const ACCENT_HEX = /^#[0-9a-fA-F]{6}$/;

/** The accent if it is exactly # and six hex digits (it goes into a style attribute), else null. */
export function safeAccentHex(value: unknown): string | null {
  return typeof value === "string" && ACCENT_HEX.test(value) ? value.toLowerCase() : null;
}

/** Percentages used in tokens.css. Keep in step with .tenant-derived there. */
export const DEEP_ACCENT_PERCENT = 81; // accent, rest black
export const WASH_ACCENT_PERCENT = 16; // accent, rest white

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function toHex(c: number[]): string {
  return `#${c
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

const BLACK = [0, 0, 0];
const WHITE = [255, 255, 255];

function mixChannels(x: number[], y: number[], percentX: number): string {
  const p = percentX / 100;
  return toHex(x.map((v, i) => v * p + y[i]! * (1 - p)));
}

/** color-mix(in srgb, a p%, b): a straight per-channel mix of the sRGB values. */
export function mixSrgb(a: string, b: string, percentA: number): string {
  return mixChannels(channels(a), channels(b), percentA);
}

export function deriveTenantColors(accentHex: string): { deep: string; wash: string } {
  const accent = channels(accentHex);
  return {
    deep: mixChannels(accent, BLACK, DEEP_ACCENT_PERCENT),
    wash: mixChannels(accent, WHITE, WASH_ACCENT_PERCENT),
  };
}

/** Largest difference in any sRGB channel (0–255) between two colors. */
export function channelDistance(a: string, b: string): number {
  const [x, y] = [channels(a), channels(b)];
  return Math.max(...x.map((v, i) => Math.abs(v - y[i]!)));
}

/** Text contrast an accent needs on the page color (PRD F17.2, WCAG AA). */
export const ACCENT_MIN_CONTRAST = 4.5;

/** How an accent reads on the page. White on the accent is always the easier of the two. */
export const accentContrast = (hex: string) => contrastRatio(hex, EMAIL_PALETTE.paper);

/**
 * The nearest darker shade of the same color that passes, or null when this one already does.
 * Mixed towards black a little at a time, so the hue stays and the change is the smallest one.
 */
export function passingAccent(hex: string): string | null {
  if (accentContrast(hex) >= ACCENT_MIN_CONTRAST) return null;
  for (let keep = 99.5; keep > 0; keep -= 0.5) {
    const darker = mixChannels(channels(hex), BLACK, keep);
    if (accentContrast(darker) >= ACCENT_MIN_CONTRAST) return darker;
  }
  return toHex(BLACK);
}
