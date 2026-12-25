// How an instant is written for a viewer (ARCHITECTURE.md section 5: slots carry ISO times).
import { DateTime } from "luxon";

/** ISO 8601 with the viewer's offset, e.g. "2026-03-08T19:30:00.000+05:30". Same instant as
 *  the UTC form; the offset lets a client in another zone read its own wall clock (F20). */
export function isoInZone(instant: Date, zone: string): string {
  const t = DateTime.fromJSDate(instant, { zone });
  if (!t.isValid) throw new RangeError(`Unknown time zone: ${zone}`);
  return t.toISO()!;
}
