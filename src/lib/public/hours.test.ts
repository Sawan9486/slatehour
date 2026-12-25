import { groupOpeningDays, openingHours } from "./hours";
import { zoneLabel, zoneName } from "./zone";

describe("openingHours", () => {
  it("is the union of staff hours per weekday, merging overlaps and touching ranges", () => {
    const days = openingHours([
      { weekday: 2, start: "10:00:00", end: "17:00:00" },
      { weekday: 2, start: "11:00", end: "19:00" },
      { weekday: 3, start: "08:00", end: "12:00" },
      { weekday: 3, start: "12:00", end: "13:00" },
      { weekday: 3, start: "14:00", end: "16:00" },
    ]);
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ weekday: 1, name: "Monday", ranges: [] });
    expect(days[1]!.ranges).toEqual([{ start: "10:00", end: "19:00" }]);
    expect(days[2]!.ranges).toEqual([
      { start: "08:00", end: "13:00" },
      { start: "14:00", end: "16:00" },
    ]);
  });

  it("groups runs of days with the same hours, as in DEMO_DATA.md", () => {
    const rows = [2, 3, 4, 5].map((weekday) => ({ weekday, start: "10:00", end: "19:00" }));
    rows.push({ weekday: 6, start: "09:00", end: "17:00" });
    expect(groupOpeningDays(openingHours(rows))).toEqual([
      { label: "Monday", hours: "Closed" },
      { label: "Tuesday – Friday", hours: "10:00 AM – 7:00 PM" },
      { label: "Saturday", hours: "9:00 AM – 5:00 PM" },
      { label: "Sunday", hours: "Closed" },
    ]);
  });
});

describe("zone labels", () => {
  it("names the zone in plain words, with the city", () => {
    expect(zoneName("America/Chicago")).toBe("Central Time");
    expect(zoneLabel("America/Los_Angeles", "Portland")).toBe("Pacific Time (Portland)");
    expect(zoneLabel("Asia/Kolkata")).toBe("India Standard Time");
  });
});
