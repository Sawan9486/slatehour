import { timeOffLabel } from "./time-off-label";

const zone = "America/Chicago";

describe("timeOffLabel", () => {
  it("reads one whole day and a run of days, ends exclusive", () => {
    expect(
      timeOffLabel(
        { startsAt: "2026-06-02T05:00:00Z", endsAt: "2026-06-03T05:00:00Z", allDay: true },
        zone,
      ),
    ).toBe("Tue, Jun 2, all day");
    expect(
      timeOffLabel(
        { startsAt: "2026-06-02T05:00:00Z", endsAt: "2026-06-06T05:00:00Z", allDay: true },
        zone,
      ),
    ).toBe("Tue, Jun 2 to Fri, Jun 5, all day");
  });
  it("reads part of a day and a span across days in the business's zone", () => {
    expect(
      timeOffLabel(
        { startsAt: "2026-06-02T18:00:00Z", endsAt: "2026-06-02T22:00:00Z", allDay: false },
        zone,
      ),
    ).toBe("Tue, Jun 2, 1:00 PM to 5:00 PM");
    expect(
      timeOffLabel(
        { startsAt: "2026-06-02T18:00:00Z", endsAt: "2026-06-03T15:00:00Z", allDay: false },
        zone,
      ),
    ).toBe("Tue, Jun 2, 1:00 PM to Wed, Jun 3, 10:00 AM");
  });
});
