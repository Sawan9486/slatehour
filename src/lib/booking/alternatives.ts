// "That time was just booked. Here are the nearest open times." (PRD F6.5): from a fresh list of
// open slots, the ones closest to the time that was asked for, in time order.

export type Alternative = { start: string; staffId: string; staffName: string };

type OpenSlot = { start: Date; staffId: string; staffName: string };

export const ALTERNATIVES = 3;

export function nearestOpen(
  open: readonly OpenSlot[],
  around: Date,
  count = ALTERNATIVES,
): Alternative[] {
  const target = around.getTime();
  const seen = new Set<number>();
  const unique: OpenSlot[] = [];
  // "Anyone" already gives one slot per start; a duplicate would only come from a caller merging
  // lists, and then the first one wins.
  for (const s of open) {
    const t = s.start.getTime();
    if (t === target || seen.has(t)) continue;
    seen.add(t);
    unique.push(s);
  }
  return unique
    .sort(
      (a, b) =>
        Math.abs(a.start.getTime() - target) - Math.abs(b.start.getTime() - target) ||
        a.start.getTime() - b.start.getTime(),
    )
    .slice(0, count)
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .map((s) => ({ start: s.start.toISOString(), staffId: s.staffId, staffName: s.staffName }));
}
