import { changeOf, formatRate } from "./change";
import { datesIn, periodFor } from "./period";

const TODAY = "2026-05-14"; // a Thursday

describe("periodFor (F15.1)", () => {
  it("defaults to the last 30 days, compared with the 30 before", () => {
    const p = periodFor({}, TODAY);
    expect(p).toMatchObject({ key: "30d", from: "2026-04-15", to: "2026-05-14", days: 30 });
    expect(p.previous).toEqual({ from: "2026-03-16", to: "2026-04-14" });
    expect(p.previousLabel).toBe("the previous 30 days");
  });
  it("takes this week Monday to Sunday, and last week before it", () => {
    const p = periodFor({ period: "week" }, TODAY);
    expect(p).toMatchObject({ from: "2026-05-11", to: "2026-05-17", previousLabel: "last week" });
    expect(p.previous).toEqual({ from: "2026-05-04", to: "2026-05-10" });
  });
  it("takes this month whole, against the previous calendar month", () => {
    const p = periodFor({ period: "month" }, "2026-03-31");
    expect(p).toMatchObject({
      from: "2026-03-01",
      to: "2026-03-31",
      days: 31,
      previousLabel: "February",
    });
    expect(p.previous).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
  it("takes the last 7 days ending today", () => {
    expect(periodFor({ period: "7d" }, TODAY)).toMatchObject({
      from: "2026-05-08",
      to: "2026-05-14",
    });
  });
  it("takes custom dates up to a year, and falls back to 30 days otherwise", () => {
    const p = periodFor({ period: "custom", from: "2026-03-01", to: "2026-03-31" }, TODAY);
    expect(p).toMatchObject({ key: "custom", days: 31, previousLabel: "the previous 31 days" });
    expect(p.previous).toEqual({ from: "2026-01-29", to: "2026-02-28" });
    for (const bad of [
      { from: "2026-03-31", to: "2026-03-01" },
      { from: "2026-02-30", to: "2026-03-01" },
      { from: "2025-01-01", to: "2026-03-01" },
      { from: "", to: "" },
    ]) {
      const f = periodFor({ period: "custom", ...bad }, TODAY);
      expect(f.key).toBe("30d");
      expect(f.note).toBeTruthy();
    }
  });
  it("lists every date in a range", () => {
    expect(datesIn("2026-02-27", "2026-03-02")).toEqual([
      "2026-02-27",
      "2026-02-28",
      "2026-03-01",
      "2026-03-02",
    ]);
  });
});

describe("changeOf (F15.3)", () => {
  it("says more, fewer, less, higher and lower in words", () => {
    expect(changeOf(17, 14, "count", "February")).toEqual({
      direction: "up",
      text: "3 more than February",
    });
    expect(
      changeOf(2, 3, "count", "last week", { one: "cancellation", many: "cancellations" }),
    ).toEqual({
      direction: "down",
      text: "1 cancellation fewer than last week",
    });
    expect(changeOf(130000, 138500, "money", "February")).toEqual({
      direction: "down",
      text: "$85 less than February",
    });
    expect(changeOf(2 / 17, 0.1, "rate", "last week")).toEqual({
      direction: "up",
      text: "1.8 points higher than last week",
    });
  });
  it("is flat when equal and has nothing to compare when either side is missing", () => {
    expect(changeOf(5, 5, "count", "x")).toEqual({ direction: "flat" });
    expect(changeOf(null, 5, "count", "x")).toEqual({ direction: "none" });
    expect(changeOf(0.1, null, "rate", "x")).toEqual({ direction: "none" });
  });
  it("formats a rate to one decimal", () => {
    expect(formatRate(2 / 17)).toBe("11.8%");
    expect(formatRate(null)).toBeNull();
  });
});
