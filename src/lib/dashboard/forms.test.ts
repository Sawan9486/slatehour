import { describe, expect, it } from "vitest";
import {
  dollarsToCents,
  initialsOf,
  parseService,
  parseStaff,
  parseTimeOff,
  parseWeekly,
} from "./forms";
import { canAddActiveStaff, limitsFor, planForStaff } from "./plans";
import { mayEditSchedule } from "./schedule";

const service = {
  name: "Balayage",
  description: "Hand-painted color.",
  category: "Color",
  durationMin: "180",
  price: "245",
  deposit: "60",
  bufferBeforeMin: "10",
  bufferAfterMin: "15",
  active: "on",
  sortOrder: "3",
};

describe("dollarsToCents", () => {
  it("reads plain and formatted amounts", () => {
    expect(dollarsToCents("85")).toBe(8500);
    expect(dollarsToCents("85.5")).toBe(8550);
    expect(dollarsToCents("$1,250.00")).toBe(125000);
    expect(dollarsToCents("0")).toBe(0);
    expect(dollarsToCents("-5")).toBeNull();
    expect(dollarsToCents("12.345")).toBeNull();
    expect(dollarsToCents("ten")).toBeNull();
  });
});

describe("parseService (F3.1)", () => {
  it("accepts a good service, in cents", () => {
    const r = parseService(service, { depositsAllowed: true });
    expect(r).toEqual({
      ok: true,
      value: {
        name: "Balayage",
        description: "Hand-painted color.",
        category: "Color",
        durationMin: 180,
        priceCents: 24500,
        depositCents: 6000,
        bufferBeforeMin: 10,
        bufferAfterMin: 15,
        active: true,
        sortOrder: 3,
      },
    });
  });

  it("names each field that is wrong", () => {
    const r = parseService(
      {
        ...service,
        name: "B",
        durationMin: "182",
        price: "5000.01",
        bufferAfterMin: "61",
        category: "",
        description: "x".repeat(281),
      },
      { depositsAllowed: true },
    );
    expect(r.ok).toBe(false);
    expect(Object.keys((r as { fieldErrors: object }).fieldErrors).sort()).toEqual([
      "bufferAfterMin",
      "category",
      "description",
      "durationMin",
      "name",
      "price",
    ]);
  });

  it("refuses a deposit above the price; on Starter the deposit is always 0", () => {
    const over = parseService({ ...service, deposit: "300" }, { depositsAllowed: true });
    expect(over).toMatchObject({
      ok: false,
      fieldErrors: { deposit: expect.stringMatching(/more than the price/) },
    });
    const starter = parseService(service, { depositsAllowed: false });
    expect(starter).toMatchObject({ ok: true, value: { depositCents: 0 } });
  });

  it("reads an unticked box as inactive and empty buffers as 0", () => {
    const r = parseService(
      { ...service, active: undefined, bufferBeforeMin: "", bufferAfterMin: "" },
      { depositsAllowed: true },
    );
    expect(r).toMatchObject({
      ok: true,
      value: { active: false, bufferBeforeMin: 0, bufferAfterMin: 0 },
    });
  });
});

describe("parseStaff (F3.3)", () => {
  it("makes initials from the name and keeps the services once each", () => {
    const id = "0b6c2b62-6a43-4f7e-9d0f-3f1f1c1a2b3c";
    const r = parseStaff({ displayName: " Hannah  Reyes ", bio: "", active: "on" }, [id, id]);
    expect(r).toMatchObject({
      ok: true,
      value: { displayName: "Hannah  Reyes", initials: "HR", serviceIds: [id], credentials: null },
    });
    expect(initialsOf("Marisol")).toBe("M");
    expect(initialsOf("Mary Ann de la Cruz")).toBe("MC");
  });

  it("refuses an empty name, a long bio and a made-up service", () => {
    const r = parseStaff({ displayName: "", bio: "x".repeat(201) }, ["nope"]);
    expect(Object.keys((r as { fieldErrors: object }).fieldErrors).sort()).toEqual([
      "bio",
      "displayName",
      "services",
    ]);
  });
});

describe("parseWeekly (F4.1, F4.2, F4.4)", () => {
  it("reads rows, skips blank ones, and sorts by day and time", () => {
    const r = parseWeekly(
      {
        "r0-day": "2",
        "r0-start": "13:00",
        "r0-end": "17:00",
        "r1-day": "2",
        "r1-start": "09:00",
        "r1-end": "12:00",
        "r2-day": "1",
        "r2-start": "",
        "r2-end": "",
      },
      "hours",
    );
    expect(r).toEqual({
      ok: true,
      value: [
        { weekday: 2, start: "09:00", end: "12:00", label: "" },
        { weekday: 2, start: "13:00", end: "17:00", label: "" },
      ],
    });
  });

  it("refuses an end before the start, a half-filled row and off-grid times", () => {
    const r = parseWeekly(
      {
        "r0-day": "1",
        "r0-start": "17:00",
        "r0-end": "09:00",
        "r1-day": "1",
        "r1-start": "09:00",
        "r1-end": "",
        "r2-day": "1",
        "r2-start": "09:02",
        "r2-end": "10:00",
      },
      "hours",
    );
    expect(r).toMatchObject({
      ok: false,
      fieldErrors: {
        "r0-start": "The end has to be after the start.",
        "r1-start": expect.stringMatching(/both times/),
        "r2-start": expect.stringMatching(/5 minutes/),
      },
    });
  });

  it("refuses overlaps within a day and more than 3 ranges of hours", () => {
    const overlap = parseWeekly(
      {
        "r0-day": "3",
        "r0-start": "09:00",
        "r0-end": "13:00",
        "r1-day": "3",
        "r1-start": "12:30",
        "r1-end": "17:00",
      },
      "hours",
    );
    expect(overlap).toMatchObject({
      ok: false,
      fieldErrors: { day3: "Wednesday: 09:00 to 13:00 overlaps 12:30 to 17:00." },
    });
    const four: Record<string, string> = {};
    ["08:00", "10:00", "12:00", "14:00"].forEach((s, i) => {
      four[`r${i}-day`] = "4";
      four[`r${i}-start`] = s;
      four[`r${i}-end`] = `${String(Number(s.slice(0, 2)) + 1).padStart(2, "0")}:00`;
    });
    expect(parseWeekly(four, "hours")).toMatchObject({
      ok: false,
      fieldErrors: { day4: expect.stringMatching(/up to 3/) },
    });
    expect(parseWeekly(four, "breaks").ok).toBe(true);
  });

  it("keeps a break's label", () => {
    const r = parseWeekly(
      { "r0-day": "5", "r0-start": "13:00", "r0-end": "13:45", "r0-label": " Lunch " },
      "breaks",
    );
    expect(r).toEqual({
      ok: true,
      value: [{ weekday: 5, start: "13:00", end: "13:45", label: "Lunch" }],
    });
  });
});

describe("parseTimeOff (F4.3)", () => {
  const zone = "America/Chicago";

  it("covers whole days in the tenant's zone, the last one included", () => {
    const r = parseTimeOff(
      { allDay: "on", startDate: "2026-07-01", endDate: "2026-07-03", reason: "Vacation" },
      zone,
    );
    expect(r).toEqual({
      ok: true,
      value: {
        startsAt: new Date("2026-07-01T05:00:00Z"),
        endsAt: new Date("2026-07-04T05:00:00Z"),
        allDay: true,
        reason: "Vacation",
      },
    });
  });

  it("reads part of a day, and an empty last day as the same day", () => {
    const r = parseTimeOff({ startDate: "2026-12-10", startTime: "13:00", endTime: "17:00" }, zone);
    expect(r).toEqual({
      ok: true,
      value: {
        startsAt: new Date("2026-12-10T19:00:00Z"),
        endsAt: new Date("2026-12-10T23:00:00Z"),
        allDay: false,
        reason: null,
      },
    });
  });

  it("refuses backwards ranges, missing times, a skipped hour and more than a year", () => {
    expect(
      parseTimeOff({ allDay: "on", startDate: "2026-07-03", endDate: "2026-07-01" }, zone),
    ).toMatchObject({
      ok: false,
      fieldErrors: { endDate: expect.any(String) },
    });
    expect(
      parseTimeOff({ startDate: "2026-07-01", startTime: "15:00", endTime: "14:00" }, zone),
    ).toMatchObject({
      ok: false,
      fieldErrors: { endTime: "The end has to be after the start." },
    });
    expect(parseTimeOff({ startDate: "2026-07-01" }, zone)).toMatchObject({
      ok: false,
      fieldErrors: { startTime: expect.any(String), endTime: expect.any(String) },
    });
    // 2:30 AM on 8 March 2026 doesn't happen in Chicago.
    expect(
      parseTimeOff({ startDate: "2026-03-08", startTime: "02:30", endTime: "04:00" }, zone),
    ).toMatchObject({
      ok: false,
      fieldErrors: { startTime: expect.stringMatching(/clocks change/) },
    });
    expect(
      parseTimeOff({ allDay: "on", startDate: "2026-01-01", endDate: "2027-01-05" }, zone),
    ).toMatchObject({
      ok: false,
      fieldErrors: { endDate: expect.stringMatching(/a year/) },
    });
    expect(parseTimeOff({ allDay: "on", startDate: "2026-02-30" }, zone).ok).toBe(false);
  });
});

describe("plan limits (F22)", () => {
  it("Studio takes 5 active staff, Starter 1 and no deposits", () => {
    expect(canAddActiveStaff("studio", 4)).toBe(true);
    expect(canAddActiveStaff("studio", 5)).toBe(false);
    expect(canAddActiveStaff("starter", 1)).toBe(false);
    expect(limitsFor("starter").deposits).toBe(false);
    expect(limitsFor("unknown").staff).toBe(1);
    expect(planForStaff(6)).toBe("practice");
    expect(planForStaff(16)).toBeNull();
  });
});

describe("mayEditSchedule (F4.5)", () => {
  const owner = { role: "owner" as const, staffId: "dana" };
  const marisol = { role: "staff" as const, staffId: "marisol" };
  it("lets the owner change anyone's hours, breaks and time off", () => {
    for (const what of ["hours", "breaks", "timeOff"] as const) {
      expect(mayEditSchedule(owner, "teo", what)).toBe(true);
    }
  });
  it("lets staff change only their own breaks and time off, and never hours", () => {
    expect(mayEditSchedule(marisol, "marisol", "breaks")).toBe(true);
    expect(mayEditSchedule(marisol, "marisol", "timeOff")).toBe(true);
    expect(mayEditSchedule(marisol, "marisol", "hours")).toBe(false);
    expect(mayEditSchedule(marisol, "teo", "breaks")).toBe(false);
    expect(mayEditSchedule(marisol, "teo", "timeOff")).toBe(false);
    expect(mayEditSchedule({ role: "staff", staffId: null }, "teo", "timeOff")).toBe(false);
  });
});
