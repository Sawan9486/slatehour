// Half-open intervals [start, end) on a number line (the engine uses epoch milliseconds). Pure:
// no dates, no zones, no clock. Every function takes intervals in any order, ignores empty ones
// (end <= start) and returns sorted, non-overlapping, non-touching intervals.

export type Interval = { readonly start: number; readonly end: number };

const nonEmpty = (i: Interval) => i.end > i.start;
const byStart = (a: Interval, b: Interval) => a.start - b.start || a.end - b.end;

/** Union: overlapping and touching intervals ([1,3) and [3,5)) become one. */
export function merge(intervals: readonly Interval[]): Interval[] {
  const sorted = intervals.filter(nonEmpty).sort(byStart);
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i.start <= last.end) {
      if (i.end > last.end) out[out.length - 1] = { start: last.start, end: i.end };
    } else {
      out.push({ start: i.start, end: i.end });
    }
  }
  return out;
}

/** The parts of `from` that no interval in `remove` covers. Touching isn't overlapping. */
export function subtract(from: readonly Interval[], remove: readonly Interval[]): Interval[] {
  const base = merge(from);
  const cuts = merge(remove);
  const out: Interval[] = [];
  let c = 0;
  for (const b of base) {
    let start = b.start;
    while (c < cuts.length && cuts[c]!.end <= start) c++;
    let k = c;
    while (k < cuts.length && cuts[k]!.start < b.end) {
      const cut = cuts[k]!;
      if (cut.start > start) out.push({ start, end: cut.start });
      start = Math.max(start, cut.end);
      k++;
    }
    if (start < b.end) out.push({ start, end: b.end });
  }
  return out;
}

/** The parts covered by both `a` and `b`. Touching intervals share nothing. */
export function intersect(a: readonly Interval[], b: readonly Interval[]): Interval[] {
  const x = merge(a);
  const y = merge(b);
  const out: Interval[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    const start = Math.max(x[i]!.start, y[j]!.start);
    const end = Math.min(x[i]!.end, y[j]!.end);
    if (start < end) out.push({ start, end });
    if (x[i]!.end < y[j]!.end) i++;
    else j++;
  }
  return out;
}

/** The smallest multiple of `step` (counted from `origin`) that is at or after `value`. */
export function alignToStep(value: number, step: number, origin = 0): number {
  if (!Number.isFinite(step) || step <= 0) throw new RangeError(`step must be positive: ${step}`);
  return origin + Math.ceil((value - origin) / step) * step;
}

/**
 * Index of the interval in a merged, sorted list that wholly contains [start, end), or -1.
 * Binary search, so a sweep over many candidates stays fast.
 */
export function containing(merged: readonly Interval[], start: number, end: number): number {
  let lo = 0;
  let hi = merged.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const m = merged[mid]!;
    if (m.end <= start) lo = mid + 1;
    else if (m.start > start) hi = mid - 1;
    else return end <= m.end ? mid : -1;
  }
  return -1;
}
