// How a figure moved against the previous period (PRD F15.3), in words. Pure.

import type { StatChange } from "@/components/dashboard/stat-figure";
import { formatCents } from "@/lib/money";

export type FigureKind = "count" | "money" | "rate";

/** "3 more than last week", "$85 less than April", "2.1 points lower than the previous 30 days". */
export function changeOf(
  current: number | null,
  previous: number | null,
  kind: FigureKind,
  against: string,
  noun?: { one: string; many: string },
): StatChange {
  if (current === null || previous === null) return { direction: "none" };
  const delta = current - previous;
  if (kind === "rate" ? Math.abs(delta) < 0.0005 : delta === 0) return { direction: "flat" };
  const up = delta > 0;
  const size = Math.abs(delta);
  let text: string;
  if (kind === "money") text = `${formatCents(size)} ${up ? "more" : "less"} than ${against}`;
  else if (kind === "rate")
    text = `${(size * 100).toFixed(1)} ${size * 100 === 1 ? "point" : "points"} ${up ? "higher" : "lower"} than ${against}`;
  else {
    const word = noun ? ` ${size === 1 ? noun.one : noun.many}` : "";
    text = `${size}${word} ${up ? "more" : "fewer"} than ${against}`;
  }
  return { direction: up ? "up" : "down", text };
}

/** 2/17 -> "11.8%"; null when nothing was due (no completed or no-show bookings). */
export const formatRate = (rate: number | null) =>
  rate === null ? null : `${(rate * 100).toFixed(1)}%`;
