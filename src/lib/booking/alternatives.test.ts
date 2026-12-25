import { nearestOpen } from "./alternatives";

const at = (hhmm: string, staffId = "a") => ({
  start: new Date(`2026-05-14T${hhmm}:00Z`),
  staffId,
  staffName: staffId.toUpperCase(),
});

describe("nearestOpen", () => {
  it("gives the 3 closest starts, either side, in time order, never the taken one", () => {
    const open = [at("09:00"), at("10:00"), at("10:15"), at("11:00"), at("13:00")];
    expect(nearestOpen(open, new Date("2026-05-14T10:30:00Z")).map((a) => a.start)).toEqual([
      "2026-05-14T10:00:00.000Z",
      "2026-05-14T10:15:00.000Z",
      "2026-05-14T11:00:00.000Z",
    ]);
    expect(nearestOpen(open, new Date("2026-05-14T10:00:00Z")).map((a) => a.start)).toEqual([
      "2026-05-14T09:00:00.000Z",
      "2026-05-14T10:15:00.000Z",
      "2026-05-14T11:00:00.000Z",
    ]);
  });

  it("lists a start once (the first person), prefers the earlier on a tie, and copes with few", () => {
    const open = [at("10:00", "b"), at("10:00", "c"), at("12:00")];
    expect(nearestOpen(open, new Date("2026-05-14T11:00:00Z"), 1)).toEqual([
      { start: "2026-05-14T10:00:00.000Z", staffId: "b", staffName: "B" },
    ]);
    expect(nearestOpen(open, new Date("2026-05-14T11:00:00Z"))).toHaveLength(2);
    expect(nearestOpen([], new Date())).toEqual([]);
  });
});
