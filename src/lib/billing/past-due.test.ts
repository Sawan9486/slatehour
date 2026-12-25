import { pastDue } from "./past-due";

const since = new Date("2026-05-01T12:00:00Z");

describe("pastDue (F16.10)", () => {
  it("gives 7 days, then pauses", () => {
    const t = { subscriptionStatus: "past_due", pastDueSince: since };
    const at = new Date("2026-05-08T12:00:00Z");
    expect(pastDue(t, new Date("2026-05-08T11:59:59Z"))).toEqual({ state: "grace", pausesAt: at });
    expect(pastDue(t, at)).toEqual({ state: "paused", pausedAt: at });
  });
  it("is fine in any other status, whatever date is left over", () => {
    for (const subscriptionStatus of ["active", "canceled", "none"]) {
      expect(pastDue({ subscriptionStatus, pastDueSince: since }, new Date("2027-01-01"))).toEqual({
        state: "ok",
      });
    }
  });
});
