// Which calendar colour each person has. The order is when they were added, so a new person never
// changes anyone else's colour, and turning someone off or filtering the view doesn't either:
// everyone in the business is counted. People added together (the demo's staff) go by their own
// order. A sixth person starts again at the first colour.

export const STAFF_COLOR_COUNT = 5;

export type ColorOrder = { id: string; createdAt: Date; sortOrder: number };

export function staffColors(people: ColorOrder[]): Map<string, number> {
  const ordered = [...people].sort(
    (a, b) =>
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.sortOrder - b.sortOrder ||
      a.id.localeCompare(b.id),
  );
  return new Map(ordered.map((p, i) => [p.id, i % STAFF_COLOR_COUNT]));
}
