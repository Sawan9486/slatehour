// PRD F5.5 and F5.6, ARCHITECTURE.md section 9: the named clock-change days in both demo zones,
// plus a client reading Chicago slots from Asia/Kolkata and America/Los_Angeles.
import { DateTime } from "luxon";
import { localToUtc, localDateOf, localTimeOf } from "@/lib/dates";
import { computeSlots, type Slot } from "./compute-slots";
import { dayClock } from "./day-clock";
import { isoInZone } from "./format";
import {
  at,
  CHICAGO,
  everyDay,
  LOS_ANGELES,
  query,
  staffMember,
  times,
  wallRange,
} from "./test-helpers";

const SPRING = ["2026-03-08", "2027-03-14"];
const FALL = ["2026-11-01", "2027-11-07"];
const ZONES = [CHICAGO, LOS_ANGELES];

const weekBefore = (date: string) => DateTime.fromISO(date).minus({ days: 7 }).toISODate()!;

function day(zone: string, date: string, hours: [string, string], extra = {}) {
  return computeSlots(
    query({
      timezone: zone,
      now: at("2026-01-01", "00:00", zone),
      horizonDays: 3650,
      from: date,
      to: date,
      staff: [staffMember({ workingHours: everyDay(...hours) })],
      ...extra,
    }),
  );
}

/** Every slot's start is a wall-clock time that exists, and maps back to the same instant. */
function expectRealWallTimes(slots: Slot[], zone: string) {
  for (const s of slots) {
    const back = localToUtc(localDateOf(s.start, zone), localTimeOf(s.start, zone), zone);
    expect(back).toEqual(s.start);
  }
}

describe.each(ZONES)("%s", (zone) => {
  describe.each(SPRING)("spring forward on %s", (date) => {
    it("is the day the clocks change", () => {
      const before = DateTime.fromISO(date, { zone }).startOf("day");
      expect(before.plus({ days: 1 }).offset - before.offset).toBe(60);
    });

    it("a 09:00 to 17:00 shift gives the same slots as the week before", () => {
      const slots = day(zone, date, ["09:00", "17:00"]);
      expect(times(slots, zone)).toEqual(
        times(day(zone, weekBefore(date), ["09:00", "17:00"]), zone),
      );
      expect(times(slots, zone)).toEqual(wallRange("09:00", "16:00"));
    });

    it("a range across 02:00 to 03:00 loses that hour, and never offers a time that doesn't exist", () => {
      const slots = day(zone, date, ["00:00", "06:00"]);
      expect(times(slots, zone)).toEqual([
        ...wallRange("00:00", "01:45"),
        ...wallRange("03:00", "05:00"),
      ]);
      expectRealWallTimes(slots, zone);
      // 01:45 plus an hour is 03:45 by the clock: real time, not wall time.
      expect(localTimeOf(slots[7]!.end, zone)).toBe("03:45");
    });

    it("a shift that starts inside the missing hour starts when the clocks jump", () => {
      const slots = day(zone, date, ["02:30", "05:00"]);
      expect(times(slots, zone)).toEqual(wallRange("03:00", "04:00"));
    });

    it("a break that ends inside the missing hour ends when the clocks jump", () => {
      const slots = day(zone, date, ["00:00", "05:00"], {
        staff: [
          staffMember({
            workingHours: everyDay("00:00", "05:00"),
            breaks: [{ weekday: 7, start: "01:00", end: "02:30" }],
          }),
        ],
      });
      expect(times(slots, zone)).toEqual(["00:00", ...wallRange("03:00", "04:00")]);
    });

    it("the day clock maps missing minutes to the jump and has 23 hours", () => {
      const clock = dayClock(date, zone);
      expect(clock.at(150, "earliest")).toBeNull();
      expect(clock.atOrNext(150, "earliest")).toBe(at(date, "03:00", zone).getTime());
      expect(clock.end - clock.start).toBe(23 * 3_600_000);
    });
  });

  describe.each(FALL)("fall back on %s", (date) => {
    it("is the day the clocks change", () => {
      const before = DateTime.fromISO(date, { zone }).startOf("day");
      expect(before.plus({ days: 1 }).offset - before.offset).toBe(-60);
    });

    it("a 09:00 to 17:00 shift gives the same slots as the week before", () => {
      const slots = day(zone, date, ["09:00", "17:00"]);
      expect(times(slots, zone)).toEqual(
        times(day(zone, weekBefore(date), ["09:00", "17:00"]), zone),
      );
    });

    it("counts 01:00 to 02:00 once by the wall clock: no duplicate 01:30", () => {
      const slots = day(zone, date, ["00:00", "04:00"]);
      const labels = times(slots, zone);
      expect(labels).toEqual(wallRange("00:00", "03:00"));
      expect(labels.filter((t) => t === "01:30")).toHaveLength(1);
      expect(new Set(slots.map((s) => s.start.getTime())).size).toBe(slots.length);
      // The 01:30 offered is the first one (daylight time).
      const first = slots.find((s) => localTimeOf(s.start, zone) === "01:30")!;
      const offsets = DateTime.fromISO(`${date}T01:30`, { zone })
        .getPossibleOffsets()
        .map((d) => d.toMillis());
      expect(first.start.getTime()).toBe(Math.min(...offsets));
      expectRealWallTimes(slots, zone);
    });

    it("a shift that ends inside the repeated hour ends at its first occurrence", () => {
      const slots = day(zone, date, ["00:00", "01:30"], {
        service: { durationMin: 30, bufferBeforeMin: 0, bufferAfterMin: 0 },
      });
      expect(times(slots, zone)).toEqual(wallRange("00:00", "01:00"));
    });

    it("a break that ends inside the repeated hour lasts to its second occurrence", () => {
      const slots = day(zone, date, ["00:00", "04:00"], {
        service: { durationMin: 15, bufferBeforeMin: 0, bufferAfterMin: 0 },
        staff: [
          staffMember({
            workingHours: everyDay("00:00", "04:00"),
            breaks: [{ weekday: 7, start: "00:30", end: "01:30" }],
          }),
        ],
      });
      // The break covers 00:30 to the second 01:30: wall times 00:30 to 01:15 are gone, and
      // 01:30 to 01:45 (first occurrence) fall inside the break too.
      expect(times(slots, zone)).toEqual([
        ...wallRange("00:00", "00:15"),
        ...wallRange("02:00", "03:45"),
      ]);
    });

    it("the day clock gives both occurrences of a repeated minute and has 25 hours", () => {
      const clock = dayClock(date, zone);
      const earliest = clock.at(90, "earliest")!;
      expect(clock.at(90, "latest")! - earliest).toBe(3_600_000);
      expect(clock.end - clock.start).toBe(25 * 3_600_000);
    });
  });

  it("no slot in the weeks around all four changes is a time that doesn't exist or repeats", () => {
    for (const date of [...SPRING, ...FALL]) {
      const slots = computeSlots(
        query({
          timezone: zone,
          now: at("2026-01-01", "00:00", zone),
          horizonDays: 3650,
          from: weekBefore(date),
          to: DateTime.fromISO(date).plus({ days: 7 }).toISODate()!,
          staff: [staffMember({ workingHours: everyDay("00:00", "24:00") })],
          service: { durationMin: 15, bufferBeforeMin: 0, bufferAfterMin: 0 },
        }),
      );
      expectRealWallTimes(slots, zone);
      const labels = slots.map(
        (s) => `${localDateOf(s.start, zone)} ${localTimeOf(s.start, zone)}`,
      );
      expect(new Set(labels).size).toBe(labels.length);
      // 15 days of 96 starts (the day is open all day), minus the four that don't exist on
      // spring forward. Fall back adds none: the repeated hour's times are offered once.
      const missing = SPRING.includes(date) ? 4 : 0;
      expect(slots).toHaveLength(15 * 96 - missing);
    }
  });
});

describe("a zone whose clocks change at midnight (America/Havana, 2026-03-08)", () => {
  it("offers nothing in the missing first hour", () => {
    const slots = day("America/Havana", "2026-03-08", ["00:00", "03:00"]);
    expect(times(slots, "America/Havana")).toEqual(wallRange("01:00", "02:00"));
    expect(dayClock("2026-03-08", "America/Havana").at(0, "earliest")).toBeNull();
  });

  it("a gap that runs to the end of the day maps to the next midnight", () => {
    // Midnight of 2026-03-08 doesn't exist in Havana, so 24:00 on the 7th is the jump itself.
    const clock = dayClock("2026-03-07", "America/Havana");
    expect(clock.atOrNext(1440, "earliest")).toBe(clock.end);
    expect(clock.at(1440, "latest")).toBe(clock.end);
    expect(dayClock("2026-03-08", "America/Havana").atOrNext(0, "earliest")).toBe(clock.end);
  });
});

describe("a client in another zone (F20)", () => {
  // Chicago 09:00 is UTC-6 before the change and UTC-5 after; Kolkata stays at UTC+5:30.
  it.each([
    ["2026-03-07", "20:30"],
    ["2026-03-08", "19:30"],
    ["2026-11-01", "20:30"],
  ])("sees Chicago's 09:00 on %s as %s in Asia/Kolkata", (date, kolkata) => {
    const [first] = day(CHICAGO, date, ["09:00", "17:00"]);
    expect(localTimeOf(first!.start, "Asia/Kolkata")).toBe(kolkata);
    expect(isoInZone(first!.start, "Asia/Kolkata")).toBe(`${date}T${kolkata}:00.000+05:30`);
  });

  it("sees Chicago's 09:00 as 07:00 in Los Angeles on both sides of a change", () => {
    for (const date of ["2026-03-07", "2026-03-08", "2026-11-01"]) {
      const [first] = day(CHICAGO, date, ["09:00", "17:00"]);
      expect(localTimeOf(first!.start, LOS_ANGELES)).toBe("07:00");
      expect(isoInZone(first!.start, LOS_ANGELES)).toMatch(/T07:00:00\.000-0[78]:00$/);
    }
  });

  it("the ISO time with an offset is the same instant as UTC", () => {
    const [first] = day(CHICAGO, "2026-03-08", ["09:00", "17:00"]);
    expect(new Date(isoInZone(first!.start, "Asia/Kolkata"))).toEqual(first!.start);
  });

  it("refuses a zone that doesn't exist", () => {
    expect(() => isoInZone(new Date(), "Not/A_Zone")).toThrow(RangeError);
  });
});
