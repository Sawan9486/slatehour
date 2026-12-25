// Formatting slot instants for people, with Intl only (safe in the browser and on the server).

const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(zone: string, key: string, options: Intl.DateTimeFormatOptions, locale = "en-US") {
  const id = `${zone}|${key}`;
  let f = cache.get(id);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { timeZone: zone, ...options });
    cache.set(id, f);
  }
  return f;
}

/** The local date, YYYY-MM-DD. */
export const dayOf = (iso: string | Date, zone: string) =>
  fmt(zone, "day", { year: "numeric", month: "2-digit", day: "2-digit" }, "en-CA").format(
    new Date(iso),
  );

/** "10:30 AM". */
export const clockOf = (iso: string | Date, zone: string) =>
  fmt(zone, "clock", { hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/** "14:30", for grouping into Morning / Afternoon / Evening. */
export const wallOf = (iso: string | Date, zone: string) =>
  fmt(zone, "wall", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

/** "Tuesday, December 22". */
export const longDateOf = (iso: string | Date, zone: string) =>
  fmt(zone, "long", { weekday: "long", month: "long", day: "numeric" }).format(new Date(iso));

/** "Tue, Dec 22". */
export const shortDateOf = (iso: string | Date, zone: string) =>
  fmt(zone, "short", { weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
