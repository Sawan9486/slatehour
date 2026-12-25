// @vitest-environment node
import { selfService, selfServiceUntil } from "./policy";

const start = new Date("2026-05-14T15:00:00Z");
const hours = (h: number) => new Date(start.getTime() - h * 3_600_000);

describe("selfService", () => {
  it("allows changes until the window, and not from the window's first moment", () => {
    const booking = { status: "confirmed" as const, startAt: start };
    expect(selfService(booking, 24, hours(25))).toEqual({ allowed: true, until: hours(24) });
    expect(selfService(booking, 24, new Date(hours(24).getTime() - 1))).toMatchObject({
      allowed: true,
    });
    expect(selfService(booking, 24, hours(24))).toEqual({
      allowed: false,
      reason: "outside_window",
      until: hours(24),
    });
    expect(selfService(booking, 48, hours(30))).toMatchObject({ reason: "outside_window" });
    expect(selfService(booking, 0, hours(0.5))).toMatchObject({ allowed: true });
  });

  it("refuses canceled, past and not-confirmed bookings", () => {
    expect(selfService({ status: "canceled", startAt: start }, 24, hours(100))).toEqual({
      allowed: false,
      reason: "canceled",
    });
    expect(selfService({ status: "confirmed", startAt: start }, 24, start)).toEqual({
      allowed: false,
      reason: "past",
    });
    for (const status of ["pending_payment", "completed", "no_show", "expired"] as const) {
      expect(selfService({ status, startAt: start }, 24, hours(100))).toEqual({
        allowed: false,
        reason: "not_active",
      });
    }
  });

  it("selfServiceUntil subtracts whole hours", () => {
    expect(selfServiceUntil(start, 48)).toEqual(hours(48));
  });
});
