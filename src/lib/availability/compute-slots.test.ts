// PRD F5.1 to F5.4 and F5.7. DST and time zones: dst.test.ts. Speed: benchmark.test.ts.
import { computeSlots } from "./compute-slots";
import { at, everyDay, query, staffMember, times, wallRange } from "./test-helpers";

const MONDAY = "2026-05-11";

describe("working hours", () => {
  it("offers every 15 minutes from opening until the last start that still fits", () => {
    const slots = computeSlots(query());
    expect(times(slots)).toEqual(wallRange("09:00", "16:00"));
    expect(slots[0]).toEqual({
      start: at(MONDAY, "09:00"),
      end: at(MONDAY, "10:00"),
      staffId: staffMember().id,
      staffName: "Avery",
    });
  });

  it("offers nothing on a day without hours", () => {
    const staff = [staffMember({ workingHours: [{ weekday: 2, start: "09:00", end: "17:00" }] })];
    expect(computeSlots(query({ staff }))).toEqual([]);
    expect(
      times(computeSlots(query({ staff, from: "2026-05-12", to: "2026-05-12" }))),
    ).toHaveLength(29);
  });

  it("aligns starts to the wall clock, not to the opening time", () => {
    const staff = [staffMember({ workingHours: everyDay("09:10", "12:00") })];
    expect(times(computeSlots(query({ staff })))).toEqual(wallRange("09:15", "11:00"));
    expect(times(computeSlots(query({ staff, stepMin: 30 })))).toEqual(
      wallRange("09:30", "11:00", 30),
    );
  });

  it("offers nothing when the service is longer than the shift", () => {
    const staff = [staffMember({ workingHours: everyDay("09:00", "09:45") })];
    expect(computeSlots(query({ staff }))).toEqual([]);
  });

  it("keeps a split shift's two ranges apart: no slot spans the gap", () => {
    const staff = [
      staffMember({
        workingHours: [
          { weekday: 1, start: "14:00", end: "18:00" },
          { weekday: 1, start: "09:00", end: "12:00" },
        ],
      }),
    ];
    expect(times(computeSlots(query({ staff })))).toEqual([
      ...wallRange("09:00", "11:00"),
      ...wallRange("14:00", "17:00"),
    ]);
  });

  it("joins ranges that touch", () => {
    const staff = [
      staffMember({
        workingHours: [
          { weekday: 1, start: "09:00", end: "12:00" },
          { weekday: 1, start: "12:00", end: "13:00" },
        ],
      }),
    ];
    expect(times(computeSlots(query({ staff })))).toEqual(wallRange("09:00", "12:00"));
  });

  it("reads Postgres times with seconds, and 24:00 as the end of the day", () => {
    const staff = [staffMember({ workingHours: everyDay("21:00:00", "24:00:00") })];
    expect(times(computeSlots(query({ staff })))).toEqual(wallRange("21:00", "23:00"));
  });

  it("rounds seconds inwards for working time and outwards for breaks", () => {
    const staff = [
      staffMember({
        workingHours: everyDay("09:00:30", "12:00:30"),
        breaks: [{ weekday: 1, start: "10:59:30", end: "11:00:30" }],
      }),
    ];
    // Working time 09:01 to 12:00; the break blocks 10:59 to 11:01.
    expect(times(computeSlots(query({ staff, service: dur(30) })))).toEqual([
      ...wallRange("09:15", "10:15"),
      ...wallRange("11:15", "11:30"),
    ]);
  });

  it("refuses times it can't read", () => {
    for (const bad of ["9:00", "09:60", "24:01", "25:00", "09:00:60", "nine"]) {
      const staff = [staffMember({ workingHours: everyDay(bad, "17:00") })];
      expect(() => computeSlots(query({ staff }))).toThrow(RangeError);
    }
  });
});

function dur(durationMin: number, bufferBeforeMin = 0, bufferAfterMin = 0) {
  return { durationMin, bufferBeforeMin, bufferAfterMin };
}

describe("buffers", () => {
  it("keep the whole block inside working hours at both edges", () => {
    const slots = computeSlots(query({ service: dur(60, 15, 15) }));
    // 09:15 - 15 = 09:00 opening; 15:45 + 60 + 15 = 17:00 closing.
    expect(times(slots)).toEqual(wallRange("09:15", "15:45"));
    // The slot itself is the appointment, without buffers.
    expect(slots[0]!.end.getTime() - slots[0]!.start.getTime()).toBe(60 * 60_000);
  });

  it("can't overlap a booking's block, but may touch it", () => {
    const booking = {
      start: at(MONDAY, "12:00"),
      blockStart: at(MONDAY, "11:45"),
      blockEnd: at(MONDAY, "13:15"),
    };
    const slots = computeSlots(
      query({ staff: [staffMember({ bookings: [booking] })], service: dur(30, 0, 15) }),
    );
    // Block of a 10:45 start: 10:45 to 11:30; 11:00: to 11:45 (touches); 11:15: overlaps.
    expect(times(slots)).toEqual([...wallRange("09:00", "11:00"), ...wallRange("13:15", "16:15")]);
  });

  it("before a break and after it", () => {
    const staff = [staffMember({ breaks: [{ weekday: 1, start: "12:00", end: "13:00" }] })];
    expect(times(computeSlots(query({ staff, service: dur(30, 10, 10) })))).toEqual([
      ...wallRange("09:15", "11:15"),
      ...wallRange("13:15", "16:15"),
    ]);
  });
});

describe("breaks, time off and bookings", () => {
  it("a break removes every start whose appointment would overlap it", () => {
    const staff = [staffMember({ breaks: [{ weekday: 1, start: "12:00", end: "13:00" }] })];
    expect(times(computeSlots(query({ staff })))).toEqual([
      ...wallRange("09:00", "11:00"),
      ...wallRange("13:00", "16:00"),
    ]);
  });

  it("a break on another weekday changes nothing", () => {
    const staff = [staffMember({ breaks: [{ weekday: 2, start: "12:00", end: "13:00" }] })];
    expect(times(computeSlots(query({ staff })))).toEqual(wallRange("09:00", "16:00"));
  });

  it("partial time off removes only the hours it covers", () => {
    const staff = [
      staffMember({ timeOff: [{ start: at(MONDAY, "10:00"), end: at(MONDAY, "11:30") }] }),
    ];
    expect(times(computeSlots(query({ staff })))).toEqual([
      "09:00",
      ...wallRange("11:30", "16:00"),
    ]);
  });

  it("all-day time off over several days removes those days", () => {
    const staff = [
      staffMember({
        timeOff: [{ start: at("2026-05-11", "00:00"), end: at("2026-05-13", "00:00") }],
      }),
    ];
    const slots = computeSlots(query({ staff, from: "2026-05-10", to: "2026-05-13" }));
    expect([...new Set(slots.map((s) => s.start.toISOString().slice(0, 10)))]).toEqual([
      "2026-05-10",
      "2026-05-13",
    ]);
  });

  it("a booking blocks its time, and the next start can begin where it ends", () => {
    const booking = {
      start: at(MONDAY, "10:00"),
      blockStart: at(MONDAY, "10:00"),
      blockEnd: at(MONDAY, "11:00"),
    };
    const staff = [staffMember({ bookings: [booking] })];
    expect(times(computeSlots(query({ staff })))).toEqual([
      "09:00",
      ...wallRange("11:00", "16:00"),
    ]);
  });

  it("a fully booked day offers nothing", () => {
    const booking = {
      start: at(MONDAY, "09:00"),
      blockStart: at(MONDAY, "09:00"),
      blockEnd: at(MONDAY, "17:00"),
    };
    expect(computeSlots(query({ staff: [staffMember({ bookings: [booking] })] }))).toEqual([]);
  });
});

describe("minimum notice and horizon", () => {
  it("drops starts earlier than now plus the notice", () => {
    const slots = computeSlots(query({ now: at(MONDAY, "08:30"), minNoticeMin: 120 }));
    expect(times(slots)).toEqual(wallRange("10:30", "16:00"));
  });

  it("keeps a start exactly at now plus the notice", () => {
    const slots = computeSlots(query({ now: at(MONDAY, "08:00"), minNoticeMin: 120 }));
    expect(times(slots)[0]).toBe("10:00");
  });

  it("offers nothing in the past", () => {
    const slots = computeSlots(
      query({ now: at("2026-05-12", "12:00"), from: "2026-05-10", to: "2026-05-12" }),
    );
    expect(slots.every((s) => s.start >= at("2026-05-12", "12:00"))).toBe(true);
    expect(times(slots)).toEqual(wallRange("12:00", "16:00"));
  });

  it("drops starts later than the horizon, keeping one exactly on it", () => {
    const slots = computeSlots(
      query({ now: at(MONDAY, "10:00"), horizonDays: 1, from: MONDAY, to: "2026-05-13" }),
    );
    expect(slots.at(-1)!.start).toEqual(at("2026-05-12", "10:00"));
    expect(slots.filter((s) => s.start >= at("2026-05-12", "00:00"))).toHaveLength(5);
  });

  it("counts the horizon in local days, so a clock change doesn't move it", () => {
    const slots = computeSlots(
      query({
        now: at("2026-03-07", "10:00"),
        horizonDays: 1,
        from: "2026-03-07",
        to: "2026-03-09",
      }),
    );
    // 24 hours after 10:00 on the 7th is 11:00 on the 8th; one local day is 10:00.
    expect(slots.at(-1)!.start).toEqual(at("2026-03-08", "10:00"));
  });

  it("uses the tenant defaults (120 minutes, 60 days) like any other value", () => {
    const now = at(MONDAY, "09:00");
    const slots = computeSlots(
      query({ now, minNoticeMin: 120, horizonDays: 60, from: MONDAY, to: "2026-07-11" }),
    );
    expect(slots[0]!.start).toEqual(at(MONDAY, "11:00"));
    expect(slots.at(-1)!.start).toEqual(at("2026-07-10", "09:00"));
  });
});

describe("anyone available (F5.7)", () => {
  const A = "00000000-0000-4000-8000-0000000000a1";
  const B = "00000000-0000-4000-8000-0000000000b2";
  const C = "00000000-0000-4000-8000-0000000000c3";
  const booked = (date: string, time: string) => ({
    start: at(date, time),
    blockStart: at(date, time),
    blockEnd: at(date, time),
  });

  it("gives one slot per start, to whoever has the fewest bookings that day", () => {
    const slots = computeSlots(
      query({
        staff: [
          // Sorted first, but busier that day.
          staffMember({ id: A, name: "Ana", sortOrder: 0, bookings: [booked(MONDAY, "18:00")] }),
          staffMember({
            id: B,
            name: "Ben",
            sortOrder: 1,
            workingHours: everyDay("08:00", "12:00"),
          }),
        ],
      }),
    );
    expect(new Set(times(slots)).size).toBe(slots.length);
    const who = (t: string) => slots.find((s) => times([s])[0] === t)?.staffName;
    expect(who("08:00")).toBe("Ben");
    expect(who("10:00")).toBe("Ben");
    expect(who("12:00")).toBe("Ana"); // only Ana works then
    expect(times(slots)).toEqual(wallRange("08:00", "16:00"));
  });

  it("only counts bookings that start on that local day", () => {
    const slots = computeSlots(
      query({
        staff: [
          staffMember({
            id: A,
            name: "Ana",
            sortOrder: 0,
            // The day before and the day after: neither counts towards Monday.
            bookings: [booked("2026-05-10", "12:00"), booked("2026-05-12", "12:00")],
          }),
          staffMember({ id: B, name: "Ben", sortOrder: 1 }),
        ],
      }),
    );
    expect(slots.every((s) => s.staffName === "Ana")).toBe(true);
  });

  it("breaks a tie on bookings by sort order, then by ID", () => {
    const tie = computeSlots(
      query({
        staff: [
          staffMember({ id: C, name: "Cy", sortOrder: 2 }),
          staffMember({ id: B, name: "Ben", sortOrder: 1 }),
        ],
      }),
    );
    expect(new Set(tie.map((s) => s.staffName))).toEqual(new Set(["Ben"]));

    const sameOrder = computeSlots(
      query({
        staff: [
          staffMember({ id: C, name: "Cy", sortOrder: 1 }),
          staffMember({ id: B, name: "Ben", sortOrder: 1 }),
        ],
      }),
    );
    expect(new Set(sameOrder.map((s) => s.staffName))).toEqual(new Set(["Ben"]));
    const reversed = computeSlots(
      query({
        staff: [
          staffMember({ id: B, name: "Ben", sortOrder: 1 }),
          staffMember({ id: C, name: "Cy", sortOrder: 1 }),
        ],
      }),
    );
    expect(reversed).toEqual(sameOrder);
  });

  it("returns slots in time order across days", () => {
    const slots = computeSlots(query({ from: MONDAY, to: "2026-05-13" }));
    const ms = slots.map((s) => s.start.getTime());
    expect(ms).toEqual([...ms].sort((a, b) => a - b));
    expect(slots).toHaveLength(29 * 3);
  });

  it("returns nothing without staff", () => {
    expect(computeSlots(query({ staff: [] }))).toEqual([]);
  });
});

describe("input checks", () => {
  it.each([
    ["a zero duration", { service: dur(0) }],
    ["a fractional duration", { service: dur(30.5) }],
    ["a negative buffer", { service: dur(30, -5) }],
    ["a fractional buffer", { service: dur(30, 0, 2.5) }],
    ["a step that doesn't divide a day", { stepMin: 7 }],
    ["a zero step", { stepMin: 0 }],
    ["negative notice", { minNoticeMin: -1 }],
    ["a negative horizon", { horizonDays: -1 }],
    ["an invalid now", { now: new Date("nope") }],
    ["from after to", { from: "2026-05-12", to: "2026-05-11" }],
    ["a date that doesn't exist", { from: "2026-02-30", to: "2026-02-30" }],
    ["an unknown zone", { timezone: "Mars/Olympus_Mons" }],
  ])("refuses %s", (_label, overrides) => {
    expect(() => computeSlots(query(overrides))).toThrow(RangeError);
  });
});

describe("empty answers", () => {
  it("a range that minimum notice or the horizon rules out entirely", () => {
    expect(computeSlots(query({ now: at("2026-05-12", "09:00") }))).toEqual([]);
    expect(computeSlots(query({ horizonDays: 5 }))).toEqual([]);
  });

  it("a staff member with no working hours, beside one who has them", () => {
    const idle = staffMember({ id: "00000000-0000-4000-8000-00000000000b", workingHours: [] });
    const slots = computeSlots(query({ staff: [idle, staffMember()] }));
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((s) => s.staffId === staffMember().id)).toBe(true);
  });
});
