// @vitest-environment node
import {
  addDays,
  isoWeekday,
  localDateOf,
  localMinutesOf,
  localTimeOf,
  localToUtc,
  minutesToTime,
  timeToMinutes,
} from "./dates";

const CHICAGO = "America/Chicago";
const LA = "America/Los_Angeles";

describe("localToUtc", () => {
  it("converts a normal local time", () => {
    expect(localToUtc("2026-05-12", "11:20", CHICAGO)).toEqual(new Date("2026-05-12T16:20:00Z"));
    expect(localToUtc("2026-05-12", "09:20", LA)).toEqual(new Date("2026-05-12T16:20:00Z"));
  });

  it("spring forward (8 March 2026): 02:30 doesn't exist, 03:00 does", () => {
    expect(localToUtc("2026-03-08", "02:30", CHICAGO)).toBeNull();
    expect(localToUtc("2026-03-08", "03:00", CHICAGO)).toEqual(new Date("2026-03-08T08:00:00Z"));
    expect(localToUtc("2026-03-08", "10:00", LA)).toEqual(new Date("2026-03-08T17:00:00Z"));
    expect(localToUtc("2026-03-07", "10:00", LA)).toEqual(new Date("2026-03-07T18:00:00Z"));
  });

  it("fall back (1 November 2026): 01:30 happens twice; the first is used", () => {
    expect(localToUtc("2026-11-01", "01:30", CHICAGO)).toEqual(new Date("2026-11-01T06:30:00Z"));
    expect(localToUtc("2026-11-01", "10:00", CHICAGO)).toEqual(new Date("2026-11-01T16:00:00Z"));
    expect(localToUtc("2026-10-31", "10:00", CHICAGO)).toEqual(new Date("2026-10-31T15:00:00Z"));
  });

  it("rejects malformed input", () => {
    expect(() => localToUtc("2026-5-1", "10:00", CHICAGO)).toThrow();
    expect(() => localToUtc("2026-05-01", "10", CHICAGO)).toThrow();
  });
});

describe("calendar helpers", () => {
  it("adds days across month ends and clock changes", () => {
    expect(addDays("2026-02-27", 2)).toBe("2026-03-01");
    expect(addDays("2026-03-07", 2)).toBe("2026-03-09");
    expect(addDays("2026-05-12", -70)).toBe("2026-03-03");
  });

  it("ISO weekday: Monday is 1", () => {
    expect(isoWeekday("2026-05-11")).toBe(1);
    expect(isoWeekday("2026-05-17")).toBe(7);
  });

  it("reads an instant back as local date, time and minutes", () => {
    const t = new Date("2026-11-01T16:00:00Z");
    expect(localDateOf(t, CHICAGO)).toBe("2026-11-01");
    expect(localTimeOf(t, CHICAGO)).toBe("10:00");
    expect(localMinutesOf(t, CHICAGO)).toBe(600);
    expect(minutesToTime(615)).toBe("10:15");
    expect(timeToMinutes("13:45")).toBe(825);
  });
});
