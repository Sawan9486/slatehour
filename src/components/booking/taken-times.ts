// Times this visitor was told were just taken. The availability API answer is cached for 30
// seconds, so a time can still be listed after someone else booked it; the picker hides these
// until the cache has long caught up. Kept in sessionStorage (this tab only, gone when it closes).

const KEY = "slatehour:taken";
/** How long a taken time stays hidden: well past the 30-second cache. */
export const TAKEN_TTL_MS = 15 * 60_000;

export type TakenTime = {
  slug: string;
  serviceId: string;
  /** The staff choice it was taken under: a staff ID, or "any" (then nobody had it free). */
  staffId: string;
  start: string;
  at: number;
};

function read(now: number): TakenTime[] {
  try {
    const raw = sessionStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(list)) return [];
    return list.filter(
      (t): t is TakenTime =>
        typeof t === "object" &&
        t !== null &&
        typeof t.start === "string" &&
        typeof t.at === "number" &&
        now - t.at < TAKEN_TTL_MS,
    );
  } catch {
    return [];
  }
}

export function rememberTaken(entry: Omit<TakenTime, "at">, now = Date.now()): void {
  try {
    const list = read(now).filter((t) => !(t.start === entry.start && t.staffId === entry.staffId));
    list.push({ ...entry, at: now });
    sessionStorage.setItem(KEY, JSON.stringify(list.slice(-50)));
  } catch {
    // Storage off (private mode): the server still refuses a taken time.
  }
}

/** Starts (ISO) to hide for this service and staff choice. */
export function takenStarts(
  slug: string,
  serviceId: string,
  staffId: string,
  now = Date.now(),
): Set<string> {
  return new Set(
    read(now)
      .filter(
        (t) =>
          t.slug === slug &&
          t.serviceId === serviceId &&
          (t.staffId === staffId || t.staffId === "any"),
      )
      .map((t) => new Date(t.start).toISOString()),
  );
}
