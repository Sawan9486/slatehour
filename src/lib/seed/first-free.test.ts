// @vitest-environment node
// What someone trying the demo sees right after a seed (or the nightly reset): every service has
// a free time soon, and several to choose from in the first two weeks. Checked with the real
// availability engine over the generated rows, on seed dates across the week, at month ends and
// in the weeks of both 2026 clock changes.
import { localToUtc } from "@/lib/dates";
import { JUNIPER, STONECROP } from "./data";
import { firstFreeTimes } from "./first-free";
import { generateTenantSeed, SEED_NOW_LOCAL } from "./generate";

const DATES = [
  "2026-12-20", // Sunday
  "2026-12-14", // Monday
  "2026-12-15", // Tuesday
  "2026-12-16", // Wednesday
  "2026-12-17", // Thursday
  "2026-12-18", // Friday
  "2026-12-19", // Saturday
  "2026-02-27", // month end, and a week before spring forward
  "2026-03-05", // the week of spring forward (8 March)
  "2026-03-31", // month end
  "2026-10-29", // the week of fall back (1 November)
  "2026-11-02", // the day after fall back
];

/** Days from the seed date (0 = that day): the first free time must fall in the first 7 days,
 *  or the first 10 for services of 120 minutes or more. */
const deadline = (durationMin: number) => (durationMin >= 120 ? 9 : 6);

describe.each([JUNIPER, STONECROP])("$name first free times", (def) => {
  it.each(DATES)("every service has a free time soon after a seed on %s", (today) => {
    const rows = generateTenantSeed(def, today, { tokenHash: () => Buffer.alloc(32) });
    const now = localToUtc(today, SEED_NOW_LOCAL, def.timezone)!;
    const all = firstFreeTimes(def, rows, today, now);
    expect(all).toHaveLength(def.services.length);
    for (const f of all) {
      const label = `${f.service} on ${today}: ${JSON.stringify(f)}`;
      expect(f.daysOut, label).not.toBeNull();
      expect(f.daysOut!, label).toBeLessThanOrEqual(deadline(f.durationMin));
      // Several times to choose from, on more than one day.
      expect(f.slots, label).toBeGreaterThanOrEqual(6);
      expect(f.days, label).toBeGreaterThanOrEqual(2);
    }
  });
});
